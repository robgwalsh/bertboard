//! The emulator as the browser drives it, in plain Rust so it can be tested
//! natively. `lib.rs` only adapts it to JavaScript.

use std::num::{NonZeroU32, NonZeroUsize};

use nes_core::inspect::ChipState;
use nes_core::ppu::{HEIGHT, PixelOrigin, WIDTH};
use nes_core::{
    Board, Buttons, Cartridge, CartridgeInfo, CpuError, MapperError, Nes, Port, Resampler,
    RomError, SaveRamError, StateError, VideoTraffic, palette,
};
use nes_trace::{Columns, DebugInfo, DebugInfoError, StepColumns, StepLog, TracingBus, VramWriter};
use thiserror::Error;

/// Events the ring holds: a whole frame (about 29,781 CPU cycles) plus the
/// longest step that can end one (a sprite DMA and the interrupt it delayed).
const EVENT_CAPACITY: NonZeroUsize = NonZeroUsize::new(32 * 1024).unwrap();

const BYTES_PER_PIXEL: usize = 4;
/// The windows the Bank Map shows: 8 KiB of `$8000`–`$FFFF`, the smallest
/// that any supported board switches, and 1 KiB of pattern memory, likewise.
const PRG_WINDOW_LEN: u16 = 0x2000;
const PRG_WINDOWS: u16 = 4;
const CHR_WINDOW_LEN: u16 = 0x0400;
const CHR_WINDOWS: u16 = 8;
const OPAQUE: u8 = 0xFF;

/// Why a ROM could not be started.
#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum LoadError {
    /// The file is not an iNES image.
    #[error(transparent)]
    Rom(#[from] RomError),
    /// The cartridge needs a board the emulator does not have.
    #[error(transparent)]
    Mapper(#[from] MapperError),
}

/// Why a pixel could not be explained.
#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum ExplainError {
    /// The state to run the frame from could not be loaded.
    #[error(transparent)]
    State(#[from] StateError),
    /// The CPU jammed while running the frame again.
    #[error(transparent)]
    Cpu(#[from] CpuError),
}

/// Why the chips' state at a cycle could not be found.
#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum InspectError {
    /// The state the recording started from could not be loaded.
    #[error(transparent)]
    State(#[from] StateError),
    /// The CPU jammed while running the recording again.
    #[error(transparent)]
    Cpu(#[from] CpuError),
    /// The cycle is not part of the current recording.
    #[error("cycle {cycle} is not in the current recording")]
    NotRecorded {
        /// The cycle asked for.
        cycle: u64,
    },
}

/// Something from outside the console that changed it during a recording,
/// so running the recording again does the same.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Input {
    Reset,
    Buttons(Port, Buttons),
}

/// Where the current recording began, so any moment of it can be run again.
#[derive(Debug, Clone)]
struct RecordingStart {
    /// The console's state as the recording began.
    state: Vec<u8>,
    /// The CPU's cycle count then.
    cpu_cycle: u64,
    /// The bus's cycle number then: the first recorded event's.
    bus_cycle: u64,
    /// What came from outside since, by the CPU cycle it came on.
    inputs: Vec<(u64, Input)>,
}

/// A console with every bus cycle of the current frame recorded.
///
/// The recording always covers one frame, from the cycle vertical blank
/// starts: after [`run_frame`](Self::run_frame), the whole frame just
/// finished; while stepping by instruction, the frame so far.
#[derive(Debug)]
pub struct Machine {
    nes: Nes<TracingBus<Board>>,
    steps: StepLog,
    /// The frame count when the recording started.
    recording_frame: u64,
    recording_start: RecordingStart,
    /// The PPU's bus traffic when the recording started.
    recording_traffic: VideoTraffic,
    palette: [[u8; 3]; 64],
    /// The last finished picture as RGBA, for a canvas.
    rgba: Box<[u8]>,
    /// The frame count when `rgba` was last converted.
    picture_frame: u64,
    debug_info: Option<DebugInfo>,
}

impl Machine {
    /// Switches on a console with the iNES image `rom` plugged in.
    ///
    /// # Errors
    ///
    /// Returns a [`LoadError`] if `rom` is not an iNES image or needs an
    /// unsupported mapper.
    pub fn new(rom: &[u8]) -> Result<Self, LoadError> {
        let board = Board::new(Cartridge::from_ines(rom)?)?;
        let nes = Nes::with_bus(TracingBus::new(board, EVENT_CAPACITY));
        let mut machine = Self {
            recording_frame: nes.board().ppu().frame_count(),
            recording_traffic: nes.board().video_traffic(),
            recording_start: RecordingStart {
                state: Vec::new(),
                cpu_cycle: 0,
                bus_cycle: 0,
                inputs: Vec::new(),
            },
            nes,
            steps: StepLog::new(),
            palette: palette::ntsc(),
            rgba: vec![OPAQUE; WIDTH * HEIGHT * BYTES_PER_PIXEL].into_boxed_slice(),
            picture_frame: 0,
            debug_info: None,
        };
        machine.start_recording();
        Ok(machine)
    }

    /// Runs to the end of the current frame.
    ///
    /// # Errors
    ///
    /// Returns a [`CpuError`] if the CPU jams on one of the opcodes that lock it up.
    pub fn run_frame(&mut self) -> Result<(), CpuError> {
        self.restart_recording_if_frame_done();
        let steps = &mut self.steps;
        let result = self
            .nes
            .run_frame_with(|cpu| steps.push(cpu.cycles(), &cpu.regs));
        self.update_picture();
        result
    }

    /// Runs one instruction.
    ///
    /// # Errors
    ///
    /// Returns a [`CpuError`] if the CPU jams on one of the opcodes that lock it up.
    pub fn step_instruction(&mut self) -> Result<(), CpuError> {
        self.restart_recording_if_frame_done();
        let cpu = self.nes.cpu();
        self.steps.push(cpu.cycles(), &cpu.regs);
        let result = self.nes.step();
        self.update_picture();
        result
    }

    /// Presses the reset button. The reset sequence's cycles join the current
    /// recording.
    pub fn reset(&mut self) {
        self.restart_recording_if_frame_done();
        self.record_input(Input::Reset);
        self.nes.reset();
        self.update_picture();
    }

    /// The whole console as bytes, to bring back with
    /// [`load_state`](Self::load_state).
    #[must_use]
    pub fn save_state(&self) -> Vec<u8> {
        self.nes.save_state()
    }

    /// Brings back a state from [`save_state`](Self::save_state). The
    /// recording starts afresh from there, as nothing of the frame before is
    /// known.
    ///
    /// # Errors
    ///
    /// Returns a [`StateError`] if `bytes` are not a state of this game; the
    /// console is left as it was.
    pub fn load_state(&mut self, bytes: &[u8]) -> Result<(), StateError> {
        self.nes.load_state(bytes)?;
        self.start_recording();
        self.convert_picture();
        Ok(())
    }

    /// What decided the colour of the pixel at `(x, y)` in the frame that
    /// follows `before`, a state saved as that frame began. The frame runs
    /// again on a copy of the console, with the PPU watching that pixel, so
    /// the console itself and its recording are untouched. `None` if the
    /// pixel was not drawn in that frame.
    ///
    /// # Errors
    ///
    /// Returns an [`ExplainError`] if `before` is not a state of this game,
    /// or the CPU jams running the frame.
    pub fn explain_pixel(
        &self,
        before: &[u8],
        x: u8,
        y: u8,
    ) -> Result<Option<PixelOrigin>, ExplainError> {
        // Every part of the copy that the state holds is replaced; the
        // reset sequence that starts it touches nothing that survives.
        let mut nes = Nes::with_bus(self.nes.board().clone());
        nes.load_state(before)?;
        nes.board_mut().probe_pixel(Some((x, y)));
        nes.run_frame()?;
        Ok(nes.board().ppu().pixel_origin().copied())
    }

    /// Everything inside the chips now.
    #[must_use]
    pub fn chip_state(&self) -> ChipState {
        self.nes.inspect()
    }

    /// Everything inside the chips as the instruction that made the
    /// recorded bus cycle `cycle` finished (or the interrupt sequence, or
    /// the DMA). The recording runs again on a copy of the console, from the
    /// state it started with and with the same buttons and resets, so the
    /// console and its recording are untouched.
    ///
    /// # Errors
    ///
    /// Returns an [`InspectError`] if `cycle` is not in the recording, or the
    /// copy cannot run.
    pub fn chip_state_at(&self, cycle: u64) -> Result<ChipState, InspectError> {
        let start = &self.recording_start;
        let recorded = self.nes.bus().cycle();
        let offset = cycle
            .checked_sub(start.bus_cycle)
            .filter(|_| cycle < recorded)
            .ok_or(InspectError::NotRecorded { cycle })?;
        let target = start.cpu_cycle + offset;
        // As in `explain_pixel`, every part of the copy the state holds is
        // replaced.
        let mut nes = Nes::with_bus(self.nes.board().clone());
        nes.board_mut().set_audio(None);
        nes.load_state(&start.state)?;
        let mut inputs = start.inputs.iter().peekable();
        while nes.cpu().cycles() <= target {
            while let Some(&(_, input)) = inputs.next_if(|&&(at, _)| at <= nes.cpu().cycles()) {
                match input {
                    Input::Reset => nes.reset(),
                    Input::Buttons(port, buttons) => nes.board_mut().set_buttons(port, buttons),
                }
            }
            if nes.cpu().cycles() <= target {
                nes.step()?;
            }
        }
        Ok(nes.inspect())
    }

    /// The instruction that last wrote the byte at `addr` of the PPU's memory
    /// through `$2007`, since the program started.
    #[must_use]
    pub fn vram_writer(&self, addr: u16) -> Option<VramWriter> {
        self.nes.bus().vram_writer(addr)
    }

    /// Starts making sound at `sample_rate` samples a second, or stops with
    /// `None`. Samples collect until [`clear_audio`](Self::clear_audio).
    pub fn set_sample_rate(&mut self, sample_rate: Option<NonZeroU32>) {
        self.nes
            .board_mut()
            .set_audio(sample_rate.map(Resampler::new));
    }

    /// Makes `scale` times as many samples a second (within 2% either way),
    /// to keep a player's queue level steady. Does nothing without sound.
    pub fn set_audio_rate_scale(&mut self, scale: f64) {
        if let Some(audio) = self.nes.board_mut().audio_mut() {
            audio.set_rate_scale(scale);
        }
    }

    /// The samples made since the last [`clear_audio`](Self::clear_audio).
    #[must_use]
    pub fn audio_samples(&self) -> &[f32] {
        self.nes.board().audio().map_or(&[], Resampler::samples)
    }

    /// Forgets the samples made so far.
    pub fn clear_audio(&mut self) {
        if let Some(audio) = self.nes.board_mut().audio_mut() {
            audio.clear();
        }
    }

    /// Sets the buttons held on the controller in `port`.
    pub fn set_buttons(&mut self, port: Port, buttons: Buttons) {
        if self.nes.board().buttons(port) != buttons {
            self.record_input(Input::Buttons(port, buttons));
        }
        self.nes.board_mut().set_buttons(port, buttons);
    }

    /// The buttons held on the controller in `port`: those the console ran
    /// with, which a loaded state brings back.
    #[must_use]
    pub fn buttons(&self, port: Port) -> Buttons {
        self.nes.board().buttons(port)
    }

    /// How many pictures the PPU has finished since power-on.
    #[must_use]
    pub fn frame_count(&self) -> u64 {
        self.nes.board().ppu().frame_count()
    }

    /// The last finished picture, as RGBA rows of `WIDTH` pixels.
    #[must_use]
    pub fn picture(&self) -> &[u8] {
        &self.rgba
    }

    /// Every bus cycle recorded so far this frame.
    #[must_use]
    pub fn events(&self) -> Columns<'_> {
        self.nes.bus().events().columns()
    }

    /// The bytes that have crossed the PPU's address bus so far this frame.
    #[must_use]
    pub fn video_traffic(&self) -> VideoTraffic {
        self.nes.board().video_traffic() - self.recording_traffic
    }

    /// The registers at each instruction recorded so far this frame.
    #[must_use]
    pub fn steps(&self) -> StepColumns<'_> {
        self.steps.columns()
    }

    /// The cartridge plugged in.
    #[must_use]
    pub fn cartridge(&self) -> CartridgeInfo {
        self.nes.board().cartridge()
    }

    /// The cartridge's battery-backed RAM, where games save; `None` without
    /// a battery.
    #[must_use]
    pub fn save_ram(&self) -> Option<&[u8]> {
        self.nes.board().save_ram()
    }

    /// Puts RAM saved from an earlier run back in the cartridge. The
    /// recording starts afresh, as the RAM it began with has changed.
    ///
    /// # Errors
    ///
    /// Returns a [`SaveRamError`] if the cartridge has no battery, or `data`
    /// is not the size of its RAM.
    pub fn load_save_ram(&mut self, data: &[u8]) -> Result<(), SaveRamError> {
        self.nes.board_mut().load_save_ram(data)?;
        self.start_recording();
        Ok(())
    }

    /// Writes to the cartridge's RAM since power-on.
    #[must_use]
    pub fn save_ram_writes(&self) -> u64 {
        self.nes.board().save_ram_writes()
    }

    /// Where each 8 KiB window of `$8000`–`$FFFF` points in program ROM now,
    /// in address order.
    #[must_use]
    pub fn prg_windows(&self) -> Vec<usize> {
        let board = self.nes.board();
        (0..PRG_WINDOWS)
            .filter_map(|window| board.prg_rom_offset(0x8000 + window * PRG_WINDOW_LEN))
            .collect()
    }

    /// Where each 1 KiB window of pattern memory points in character ROM or
    /// RAM now, in address order.
    #[must_use]
    pub fn chr_windows(&self) -> Vec<usize> {
        let board = self.nes.board();
        (0..CHR_WINDOWS)
            .map(|window| board.chr_offset(window * CHR_WINDOW_LEN))
            .collect()
    }

    /// Loads ld65 debug information for the running program, replacing any
    /// loaded before.
    ///
    /// # Errors
    ///
    /// Returns a [`DebugInfoError`] if `text` is not ld65 debug information.
    pub fn load_debug_info(&mut self, text: &str) -> Result<(), DebugInfoError> {
        self.debug_info = Some(DebugInfo::parse(text)?);
        Ok(())
    }

    /// The loaded debug information, if any.
    #[must_use]
    pub fn debug_info(&self) -> Option<&DebugInfo> {
        self.debug_info.as_ref()
    }

    /// Starts a new recording if the current one holds a finished frame.
    fn restart_recording_if_frame_done(&mut self) {
        if self.frame_count() != self.recording_frame {
            self.start_recording();
        }
    }

    fn start_recording(&mut self) {
        self.nes.bus_mut().events_mut().clear();
        self.steps.clear();
        self.recording_frame = self.frame_count();
        self.recording_traffic = self.nes.board().video_traffic();
        self.recording_start = RecordingStart {
            state: self.nes.save_state(),
            cpu_cycle: self.nes.cpu().cycles(),
            bus_cycle: self.nes.bus().cycle(),
            inputs: Vec::new(),
        };
    }

    /// Notes `input` as coming now, before it is applied.
    fn record_input(&mut self, input: Input) {
        let cycle = self.nes.cpu().cycles();
        self.recording_start.inputs.push((cycle, input));
    }

    /// Converts the picture to RGBA if the PPU has finished a new one.
    fn update_picture(&mut self) {
        if self.frame_count() != self.picture_frame {
            self.convert_picture();
        }
    }

    /// Converts the last finished picture to RGBA.
    fn convert_picture(&mut self) {
        self.picture_frame = self.frame_count();
        let pixels = self.nes.frame().pixels();
        let (rgba, _) = self.rgba.as_chunks_mut::<BYTES_PER_PIXEL>();
        for (rgba, &index) in rgba.iter_mut().zip(pixels) {
            rgba[..3].copy_from_slice(&self.palette[usize::from(index & 0x3F)]);
        }
    }
}

#[cfg(test)]
mod tests {
    use nes_core::ppu::{DOTS_PER_LINE, LINES_PER_FRAME, VBLANK_LINE};
    use nes_core::{Bus, WriteKind};
    use nes_trace::AccessKind;

    use super::*;

    /// An iNES image whose program turns on the background, then loops on
    /// `JMP` forever.
    fn rom() -> Vec<u8> {
        let program = [
            0xA9, 0x08, // LDA #$08: show the background
            0x8D, 0x01, 0x20, // STA PPUMASK
            0x4C, 0x05, 0x80, // loop: JMP loop
        ];
        let mut prg = vec![0xEA; 0x4000];
        prg[..program.len()].copy_from_slice(&program);
        prg[0x3FFA..].copy_from_slice(&[0x00, 0x80, 0x00, 0x80, 0x00, 0x80]);
        let mut image = b"NES\x1A\x01\x01".to_vec();
        image.resize(16, 0);
        image.extend(prg);
        image.resize(image.len() + 0x2000, 0);
        image
    }

    fn machine() -> Machine {
        Machine::new(&rom()).unwrap()
    }

    /// A machine running a program that strobes controller 1 and keeps the
    /// A button's bit at `$00`, forever.
    fn pad_reader() -> Machine {
        let program = [
            0xA9, 0x01, // loop: LDA #1
            0x8D, 0x16, 0x40, // STA $4016
            0xA9, 0x00, // LDA #0
            0x8D, 0x16, 0x40, // STA $4016
            0xAD, 0x16, 0x40, // LDA $4016
            0x85, 0x00, // STA $00
            0x4C, 0x00, 0x80, // JMP loop
        ];
        let mut image = rom();
        image[16..16 + program.len()].copy_from_slice(&program);
        Machine::new(&image).unwrap()
    }

    /// The cycle of the last recorded event.
    fn last_cycle(machine: &Machine) -> u64 {
        machine.nes.bus().cycle() - 1
    }

    #[test]
    fn the_state_at_the_last_cycle_is_the_state_now() {
        let mut machine = machine();
        machine.run_frame().unwrap();
        machine.run_frame().unwrap();
        assert_eq!(
            machine.chip_state_at(last_cycle(&machine)),
            Ok(machine.chip_state())
        );
    }

    #[test]
    fn the_state_at_an_earlier_cycle_is_the_state_after_its_instruction() {
        let mut machine = pad_reader();
        machine.run_frame().unwrap();
        let mut seen = Vec::new();
        for step in 0..40 {
            if step == 12 {
                machine.set_buttons(Port::One, Buttons::A);
            }
            if step == 25 {
                machine.reset();
            }
            machine.step_instruction().unwrap();
            seen.push((last_cycle(&machine), machine.chip_state()));
        }
        assert_eq!(
            seen.iter().map(|(_, state)| state.ram[0] & 1).max(),
            Some(1),
            "the program saw A held"
        );
        for (cycle, state) in seen {
            assert_eq!(
                machine.chip_state_at(cycle).as_ref(),
                Ok(&state),
                "cycle {cycle}"
            );
        }
    }

    #[test]
    fn cycles_outside_the_recording_have_no_state() {
        let mut machine = machine();
        machine.run_frame().unwrap();
        let first = machine.recording_start.bus_cycle;
        machine.run_frame().unwrap();
        assert_eq!(
            machine.chip_state_at(first),
            Err(InspectError::NotRecorded { cycle: first })
        );
        let next = last_cycle(&machine) + 1;
        assert_eq!(
            machine.chip_state_at(next),
            Err(InspectError::NotRecorded { cycle: next })
        );
    }

    #[test]
    fn reset_restarts_the_program_from_its_vector_keeping_ram() {
        let mut machine = machine();
        machine.run_frame().unwrap();
        machine.nes.board_mut().write(0x0300, 0x77, WriteKind::Data);
        machine.reset();
        let reads: Vec<u16> = machine
            .events()
            .addrs
            .iter()
            .rev()
            .take(2)
            .copied()
            .collect();
        assert_eq!(reads, [0xFFFD, 0xFFFC], "the reset vector is read last");
        assert_eq!(machine.nes.cpu().regs.pc, 0x8000);
        assert_eq!(machine.nes.board().peek(0x0300), Some(0x77));
    }

    #[test]
    fn a_loaded_state_brings_back_the_picture_and_starts_a_new_recording() {
        let mut machine = machine();
        machine.run_frame().unwrap();
        let state = machine.save_state();
        let picture = machine.rgba.clone();
        machine.nes.board_mut().write(0x0300, 0x77, WriteKind::Data);
        machine.run_frame().unwrap();
        // Black, so the test sees the picture converted again.
        for pixel in machine.rgba.as_chunks_mut::<BYTES_PER_PIXEL>().0 {
            pixel[..3].fill(0);
        }

        machine.load_state(&state).unwrap();
        assert_eq!(machine.rgba, picture);
        assert!(
            machine.events().addrs.is_empty(),
            "the recording starts afresh"
        );
        assert_eq!(machine.nes.board().peek(0x0300), Some(0x00));
        assert_eq!(
            machine.load_state(b"junk"),
            Err(StateError::NotAState),
            "junk is refused"
        );
    }

    #[test]
    fn a_loaded_state_brings_back_the_buttons_it_was_saved_with() {
        let mut machine = machine();
        machine.set_buttons(Port::Two, Buttons::A);
        let state = machine.save_state();
        machine.set_buttons(Port::Two, Buttons::B);
        machine.load_state(&state).unwrap();
        assert_eq!(machine.buttons(Port::One), Buttons::empty());
        assert_eq!(machine.buttons(Port::Two), Buttons::A);
    }

    #[test]
    fn explains_a_pixel_of_the_frame_after_a_state_without_disturbing_the_console() {
        let mut machine = machine();
        machine.run_frame().unwrap();
        let before = machine.save_state();
        machine.run_frame().unwrap();
        let after = machine.save_state();
        let events = machine.events().addrs.len();

        let origin = machine.explain_pixel(&before, 100, 50).unwrap().unwrap();
        assert_eq!((origin.x, origin.y), (100, 50));
        assert_eq!(
            origin.colour,
            machine.nes.frame().pixels()[50 * WIDTH + 100]
        );
        assert_eq!(machine.save_state(), after);
        assert_eq!(machine.events().addrs.len(), events);
        assert!(matches!(
            machine.explain_pixel(b"junk", 0, 0),
            Err(ExplainError::State(StateError::NotAState))
        ));
    }

    #[test]
    fn keeps_the_ram_of_battery_backed_cartridges() {
        assert_eq!(machine().save_ram(), None, "no battery");
        let mut image = rom();
        image[6] |= 0b0000_0010;
        let mut machine = Machine::new(&image).unwrap();
        let mut save = vec![0; 8 * 1024];
        save[0] = 0x5A;
        machine.load_save_ram(&save).unwrap();
        assert_eq!(machine.save_ram().map(|ram| ram[0]), Some(0x5A));
        assert_eq!(machine.save_ram_writes(), 0);
        assert_eq!(
            machine.load_save_ram(&[1, 2, 3]),
            Err(SaveRamError::Length {
                expected: 8 * 1024,
                len: 3
            })
        );
    }

    #[test]
    fn shows_where_each_bank_window_points() {
        let machine = machine();
        assert_eq!(machine.cartridge().board, "NROM");
        // 16 KiB of program ROM, mirrored at $C000.
        assert_eq!(machine.prg_windows(), [0x0000, 0x2000, 0x0000, 0x2000]);
        assert_eq!(
            machine.chr_windows(),
            [
                0x0000, 0x0400, 0x0800, 0x0C00, 0x1000, 0x1400, 0x1800, 0x1C00
            ]
        );
    }

    #[test]
    fn rejects_files_that_are_not_roms() {
        assert_eq!(
            Machine::new(b"hello").unwrap_err(),
            LoadError::Rom(RomError::TooShort { len: 5 })
        );
        let mut rom = rom();
        rom[6] = 0x50;
        assert_eq!(
            Machine::new(&rom).unwrap_err(),
            LoadError::Mapper(MapperError::Unsupported { mapper: 5 })
        );
    }

    #[test]
    fn a_frame_records_every_cycle_from_vblank_to_vblank() {
        let mut machine = machine();
        machine.run_frame().unwrap();
        machine.run_frame().unwrap();
        let events = machine.events();
        let len = events.cycles.len();
        assert!((29_780..=29_782).contains(&len), "{len} events");
        assert_eq!(events.oldest, 0);
        assert_eq!(events.scanlines[0], VBLANK_LINE);
        assert_eq!(events.scanlines[len - 1], VBLANK_LINE);
        assert!(events.scanlines.iter().all(|&line| line < LINES_PER_FRAME));
        assert!(events.dots.iter().all(|&dot| dot < DOTS_PER_LINE));
        assert!(events.cycles.windows(2).all(|pair| pair[1] == pair[0] + 1));
    }

    #[test]
    fn steps_line_up_with_opcode_fetches() {
        let mut machine = machine();
        machine.run_frame().unwrap();
        let events = machine.events();
        let fetches: Vec<_> = events
            .kinds
            .iter()
            .zip(events.cycles)
            .filter(|&(&kind, _)| kind == AccessKind::OpcodeFetch)
            .map(|(_, &cycle)| cycle)
            .collect();
        assert_eq!(machine.steps().cycles, fetches);
        assert!(machine.steps().pcs.iter().skip(2).all(|&pc| pc == 0x8005));
    }

    #[test]
    fn stepping_continues_the_frame_and_then_starts_the_next() {
        let mut machine = machine();
        machine.run_frame().unwrap();
        machine.step_instruction().unwrap();
        machine.step_instruction().unwrap();
        assert_eq!(machine.steps().cycles.len(), 2, "a new frame began");
        assert_eq!(machine.events().cycles.len(), 6, "two 3-cycle JMPs");

        let frame = machine.frame_count();
        while machine.frame_count() == frame {
            machine.step_instruction().unwrap();
        }
        let whole_frame = machine.events().cycles.len();
        assert!(whole_frame > 29_000, "{whole_frame} events");
        machine.run_frame().unwrap();
        assert!(machine.events().cycles.len() >= 29_780);
    }

    #[test]
    fn picture_is_opaque_rgba_from_the_ntsc_palette() {
        let mut machine = machine();
        machine.run_frame().unwrap();
        let picture = machine.picture();
        assert_eq!(picture.len(), WIDTH * HEIGHT * 4);
        let index = machine.nes.frame().pixels()[0];
        let [r, g, b] = palette::ntsc()[usize::from(index)];
        assert_eq!(picture[..4], [r, g, b, OPAQUE]);
    }

    #[test]
    fn video_traffic_covers_the_recorded_frame() {
        let mut machine = machine();
        // The test ROM's PPUMASK write lands while the PPU is still warming
        // up, so show the background once it is ready.
        machine.run_frame().unwrap();
        machine.run_frame().unwrap();
        machine.nes.board_mut().write(0x2001, 0x08, WriteKind::Data);
        machine.run_frame().unwrap();
        machine.run_frame().unwrap();
        let traffic = machine.video_traffic();
        assert_eq!(traffic.attribute_reads, 241 * 34, "{traffic:?}");
        machine.step_instruction().unwrap();
        assert!(
            machine.video_traffic().attribute_reads < 34,
            "a new frame began"
        );
    }

    #[test]
    fn makes_a_frame_of_sound_per_frame_once_switched_on() {
        let mut machine = machine();
        machine.run_frame().unwrap();
        assert_eq!(machine.audio_samples(), []);
        machine.set_sample_rate(NonZeroU32::new(48_000));
        machine.run_frame().unwrap();
        let samples = machine.audio_samples().len();
        assert!((798..=800).contains(&samples), "{samples} samples");
        machine.clear_audio();
        assert_eq!(machine.audio_samples(), []);
        machine.set_audio_rate_scale(1.02);
        machine.run_frame().unwrap();
        assert!(machine.audio_samples().len() > 812);
        machine.set_sample_rate(None);
        assert_eq!(machine.audio_samples(), []);
    }

    #[test]
    fn debug_info_replaces_and_rejects() {
        let mut machine = machine();
        assert!(machine.debug_info().is_none());
        assert!(machine.load_debug_info("nonsense").is_err());
        machine
            .load_debug_info("version\tmajor=2,minor=0\n")
            .unwrap();
        assert!(machine.debug_info().is_some());
    }
}
