//! WebAssembly bindings for the nes emulator.
//!
//! This crate stays a thin layer over [`Machine`]. Bulk data (the picture,
//! the per-cycle event columns and the audio samples) never crosses the boundary as JavaScript
//! objects: the browser reads it in place, through typed arrays over wasm
//! memory at the pointers these methods return. Those views are only valid
//! until the next call that runs the emulator, which may move or grow the
//! buffers.

mod chips;
mod controller_port;
mod machine;
mod provenance;

use std::num::NonZeroU32;

use nes_core::{BOARDS, Buttons, Cartridge, Instruction, palette};
use nes_trace::{Place, SourceLine, place_name};
use wasm_bindgen::prelude::{JsError, wasm_bindgen};

pub use chips::{
    ApuState, ChipState, CpuState, DmcState, EnvelopeState, FrameCounterState, LengthState,
    MapperState, NoiseState, OpcodeInfo, PadState, PpuState, PulseState, SweepState, TriangleState,
};
pub use controller_port::ControllerPort;
pub use machine::{ExplainError, InspectError, LoadError, Machine};
pub use provenance::{CodePlace, PixelOrigin, PixelSource, SpriteOrigin, TileOrigin};

/// The emulator's version, from the workspace manifest.
#[wasm_bindgen]
#[must_use]
pub fn version() -> String {
    env!("CARGO_PKG_VERSION").to_owned()
}

/// The colour of each of the 64 colour indices, as red, green and blue bytes
/// one after another: NESdev's measured NTSC palette, as pictures are drawn.
#[wasm_bindgen(js_name = ntscPalette)]
#[must_use]
pub fn ntsc_palette() -> Vec<u8> {
    palette::ntsc().as_flattened().to_vec()
}

/// Every opcode, decoded, in opcode order: the CPU's own decode table.
#[wasm_bindgen(js_name = opcodeTable)]
#[must_use]
pub fn opcode_table() -> Vec<OpcodeInfo> {
    (0..=u8::MAX)
        .map(|opcode| {
            let instruction = Instruction::decode(opcode);
            OpcodeInfo {
                mnemonic: instruction.mnemonic.name().to_owned(),
                mode: instruction.mode.to_string(),
                official: instruction.official,
            }
        })
        .collect()
}

/// A board the emulator runs; see [`nes_core::BoardKind`].
#[wasm_bindgen(getter_with_clone)]
#[derive(Debug, Clone)]
pub struct BoardInfo {
    /// The iNES mapper number.
    pub mapper: u16,
    /// The board's name, unique among the supported boards.
    pub board: String,
    /// The part that switches banks; none on boards that switch nothing.
    #[wasm_bindgen(js_name = bankingChip)]
    pub banking_chip: Option<String>,
}

/// Every board the emulator runs, by mapper number.
#[wasm_bindgen(js_name = supportedBoards)]
#[must_use]
pub fn supported_boards() -> Vec<BoardInfo> {
    BOARDS
        .iter()
        .map(|kind| BoardInfo {
            mapper: kind.mapper,
            board: kind.board.to_owned(),
            banking_chip: kind.banking_chip.map(str::to_owned),
        })
        .collect()
}

/// The iNES mapper number in a ROM's header, or none if `rom` is not an
/// iNES image, so a page can say which board a ROM it cannot run needs.
#[wasm_bindgen(js_name = romMapper)]
#[must_use]
pub fn rom_mapper(rom: &[u8]) -> Option<u16> {
    Cartridge::from_ines(rom)
        .ok()
        .map(|cartridge| cartridge.mapper())
}

/// A source file named in the loaded debug information.
#[wasm_bindgen(getter_with_clone)]
#[derive(Debug, Clone)]
pub struct SourceFileInfo {
    /// The name the assembler was given.
    pub name: String,
    /// Its size in bytes when it was assembled.
    pub size: u32,
    /// Whether any program line comes from it (false for `.incbin` data).
    #[wasm_bindgen(js_name = hasLines)]
    pub has_lines: bool,
}

/// A line of source: an index into [`Emulator::source_files`] and a line
/// number counted from 1.
#[wasm_bindgen]
#[derive(Debug, Clone, Copy)]
pub struct SourceLocation {
    /// Index of the file in [`Emulator::source_files`].
    pub file: u32,
    /// Line number, counted from 1.
    pub line: u32,
}

/// The places one source line's bytes are at: offsets into program ROM, and
/// CPU addresses for bytes elsewhere, such as variables in RAM.
#[wasm_bindgen(getter_with_clone)]
#[derive(Debug, Clone, Default)]
pub struct SourcePlaces {
    /// Offsets into program ROM, in order.
    #[wasm_bindgen(js_name = romOffsets)]
    pub rom_offsets: Vec<u32>,
    /// CPU addresses outside program ROM, in order.
    pub addresses: Vec<u16>,
}

/// What the cartridge plugged in is.
#[wasm_bindgen(getter_with_clone)]
#[derive(Debug, Clone)]
pub struct CartridgeInfo {
    /// The iNES mapper number.
    pub mapper: u16,
    /// The board family, such as `NROM` or `TxROM`.
    pub board: String,
    /// The part that switches banks, such as `MMC3`; none on boards that
    /// switch nothing.
    #[wasm_bindgen(js_name = bankingChip)]
    pub banking_chip: Option<String>,
    /// Bytes of program ROM.
    #[wasm_bindgen(js_name = prgRomLength)]
    pub prg_rom_len: u32,
    /// Bytes of character memory: the ROM, then the RAM.
    #[wasm_bindgen(js_name = chrLength)]
    pub chr_len: u32,
    /// Bytes of that which are RAM.
    #[wasm_bindgen(js_name = chrRamLength)]
    pub chr_ram_len: u32,
    /// Bytes of RAM at `$6000`.
    #[wasm_bindgen(js_name = prgRamLength)]
    pub prg_ram_len: u32,
    /// Whether a battery keeps that RAM, so games save in it.
    pub battery: bool,
}

/// The emulator, as JavaScript sees it.
#[wasm_bindgen]
#[derive(Debug)]
pub struct Emulator {
    machine: Machine,
}

#[wasm_bindgen]
impl Emulator {
    /// Switches on a console with the iNES image `rom` plugged in.
    ///
    /// # Errors
    ///
    /// Fails if `rom` is not an iNES image or needs an unsupported mapper.
    #[wasm_bindgen(constructor)]
    pub fn new(rom: &[u8]) -> Result<Self, JsError> {
        Ok(Self {
            machine: Machine::new(rom)?,
        })
    }

    /// Runs to the end of the current frame.
    ///
    /// # Errors
    ///
    /// Fails if the CPU jams on one of the opcodes that lock it up.
    #[wasm_bindgen(js_name = runFrame)]
    pub fn run_frame(&mut self) -> Result<(), JsError> {
        Ok(self.machine.run_frame()?)
    }

    /// Runs one instruction.
    ///
    /// # Errors
    ///
    /// Fails if the CPU jams on one of the opcodes that lock it up.
    #[wasm_bindgen(js_name = stepInstruction)]
    pub fn step_instruction(&mut self) -> Result<(), JsError> {
        Ok(self.machine.step_instruction()?)
    }

    /// Presses the console's reset button: the program starts again from its
    /// reset vector, keeping RAM and the cartridge's state.
    pub fn reset(&mut self) {
        self.machine.reset();
    }

    /// The whole console as bytes: a save state, without the cartridge's ROM.
    #[wasm_bindgen(js_name = saveState)]
    #[must_use]
    pub fn save_state(&self) -> Vec<u8> {
        self.machine.save_state()
    }

    /// Brings back a state from [`save_state`](Self::save_state); the
    /// recording starts afresh from there.
    ///
    /// # Errors
    ///
    /// Fails if `bytes` are not a save state of this game, or are from
    /// another version of the emulator; the console is left as it was.
    #[wasm_bindgen(js_name = loadState)]
    pub fn load_state(&mut self, bytes: &[u8]) -> Result<(), JsError> {
        Ok(self.machine.load_state(bytes)?)
    }

    /// What decided the colour of the pixel at `(x, y)` in the frame that
    /// follows `before`, a save state taken as that frame began; undefined
    /// if the pixel was not drawn. The frame runs again on a copy of the
    /// console.
    ///
    /// # Errors
    ///
    /// Fails if `before` is not a state of this game, or the CPU jams.
    #[wasm_bindgen(js_name = explainPixel)]
    pub fn explain_pixel(
        &self,
        before: &[u8],
        x: u8,
        y: u8,
    ) -> Result<Option<PixelOrigin>, JsError> {
        Ok(self.machine.explain_pixel(before, x, y)?.map(Into::into))
    }

    /// Everything inside the chips now: registers, counters and memories.
    #[wasm_bindgen(js_name = chipState)]
    #[must_use]
    pub fn chip_state(&self) -> ChipState {
        self.machine.chip_state().into()
    }

    /// Everything inside the chips as the instruction that made recorded
    /// bus cycle `cycle` finished, found by running the recording again on
    /// a copy of the console.
    ///
    /// # Errors
    ///
    /// Fails if `cycle` is not in the current recording, or the copy jams.
    #[wasm_bindgen(js_name = chipStateAt)]
    pub fn chip_state_at(&self, cycle: u64) -> Result<ChipState, JsError> {
        Ok(self.machine.chip_state_at(cycle)?.into())
    }

    /// The instruction that last wrote the byte at `addr` of the PPU's
    /// memory through `$2007`, since the program started.
    #[wasm_bindgen(js_name = vramWriter)]
    #[must_use]
    pub fn vram_writer(&self, addr: u16) -> Option<CodePlace> {
        self.machine.vram_writer(addr).map(Into::into)
    }

    /// Sets the buttons held on the controller in `port`, as a bitmask:
    /// A, B, Select, Start, Up, Down, Left, Right from bit 0 up.
    #[wasm_bindgen(js_name = setButtons)]
    pub fn set_buttons(&mut self, port: ControllerPort, buttons: u8) {
        self.machine
            .set_buttons(port.into(), Buttons::from_bits_truncate(buttons));
    }

    /// The buttons held on the controller in `port`, as [`Self::set_buttons`]
    /// takes them. A loaded state brings back the buttons it was saved with.
    #[wasm_bindgen(js_name = heldButtons)]
    #[must_use]
    pub fn held_buttons(&self, port: ControllerPort) -> u8 {
        self.machine.buttons(port.into()).bits()
    }

    /// Starts making sound at `sample_rate` samples a second, or stops with 0.
    #[wasm_bindgen(js_name = setSampleRate)]
    pub fn set_sample_rate(&mut self, sample_rate: u32) {
        self.machine.set_sample_rate(NonZeroU32::new(sample_rate));
    }

    /// Makes `scale` times as many samples a second, within 2% either way.
    #[wasm_bindgen(js_name = setAudioRateScale)]
    pub fn set_audio_rate_scale(&mut self, scale: f64) {
        self.machine.set_audio_rate_scale(scale);
    }

    /// How many audio samples have been made since the last `clearAudio`.
    #[wasm_bindgen(js_name = audioSampleCount)]
    #[must_use]
    pub fn audio_sample_count(&self) -> usize {
        self.machine.audio_samples().len()
    }

    /// The audio samples: 32-bit floats, centred on 0.
    #[wasm_bindgen(js_name = audioSamplesPtr)]
    #[must_use]
    pub fn audio_samples_ptr(&self) -> *const f32 {
        self.machine.audio_samples().as_ptr()
    }

    /// Forgets the audio samples made so far.
    #[wasm_bindgen(js_name = clearAudio)]
    pub fn clear_audio(&mut self) {
        self.machine.clear_audio();
    }

    /// How many pictures the PPU has finished since power-on.
    #[wasm_bindgen(js_name = frameCount)]
    #[must_use]
    pub fn frame_count(&self) -> u64 {
        self.machine.frame_count()
    }

    /// The last finished picture: 256×240 RGBA bytes.
    #[wasm_bindgen(js_name = picturePtr)]
    #[must_use]
    pub fn picture_ptr(&self) -> *const u8 {
        self.machine.picture().as_ptr()
    }

    /// What the cartridge plugged in is.
    #[must_use]
    pub fn cartridge(&self) -> CartridgeInfo {
        let info = self.machine.cartridge();
        CartridgeInfo {
            mapper: info.mapper,
            board: info.board.to_owned(),
            banking_chip: info.banking_chip.map(str::to_owned),
            prg_rom_len: memory_len_u32(info.prg_rom_len),
            chr_len: memory_len_u32(info.chr_len),
            chr_ram_len: memory_len_u32(info.chr_ram_len),
            prg_ram_len: memory_len_u32(info.prg_ram_len),
            battery: info.battery,
        }
    }

    /// A copy of the cartridge's battery-backed RAM, where games save;
    /// undefined without a battery.
    #[wasm_bindgen(js_name = saveRam)]
    #[must_use]
    pub fn save_ram(&self) -> Option<Vec<u8>> {
        self.machine.save_ram().map(<[u8]>::to_vec)
    }

    /// Puts RAM saved from an earlier run back in the cartridge, before the
    /// game runs.
    ///
    /// # Errors
    ///
    /// Fails if the cartridge has no battery, or `data` is not the size of
    /// its RAM.
    #[wasm_bindgen(js_name = loadSaveRam)]
    pub fn load_save_ram(&mut self, data: &[u8]) -> Result<(), JsError> {
        Ok(self.machine.load_save_ram(data)?)
    }

    /// Writes to the cartridge's RAM since power-on: when it changes, there
    /// is something new to save.
    #[wasm_bindgen(js_name = saveRamWrites)]
    #[must_use]
    pub fn save_ram_writes(&self) -> u64 {
        self.machine.save_ram_writes()
    }

    /// Where each 8 KiB window of `$8000`–`$FFFF` points in program ROM now.
    #[wasm_bindgen(js_name = prgWindows)]
    #[must_use]
    pub fn prg_windows(&self) -> Vec<u32> {
        self.machine
            .prg_windows()
            .into_iter()
            .map(memory_len_u32)
            .collect()
    }

    /// Where each 1 KiB window of pattern memory points in character memory
    /// now.
    #[wasm_bindgen(js_name = chrWindows)]
    #[must_use]
    pub fn chr_windows(&self) -> Vec<u32> {
        self.machine
            .chr_windows()
            .into_iter()
            .map(memory_len_u32)
            .collect()
    }

    /// Pattern-table bytes the PPU has read this frame.
    #[wasm_bindgen(js_name = videoPatternReads)]
    #[must_use]
    pub fn video_pattern_reads(&self) -> u32 {
        frame_count_u32(self.machine.video_traffic().pattern_reads)
    }

    /// Nametable entries the PPU has read this frame.
    #[wasm_bindgen(js_name = videoNametableReads)]
    #[must_use]
    pub fn video_nametable_reads(&self) -> u32 {
        frame_count_u32(self.machine.video_traffic().nametable_reads)
    }

    /// Attribute bytes the PPU has read this frame.
    #[wasm_bindgen(js_name = videoAttributeReads)]
    #[must_use]
    pub fn video_attribute_reads(&self) -> u32 {
        frame_count_u32(self.machine.video_traffic().attribute_reads)
    }

    /// Bytes written to the PPU's memory through `$2007` this frame.
    #[wasm_bindgen(js_name = videoWrites)]
    #[must_use]
    pub fn video_writes(&self) -> u32 {
        frame_count_u32(self.machine.video_traffic().writes)
    }

    /// How many bus events are recorded this frame.
    #[wasm_bindgen(js_name = eventCount)]
    #[must_use]
    pub fn event_count(&self) -> usize {
        self.machine.events().cycles.len()
    }

    /// The slot holding the oldest event: 0 unless the recording wrapped.
    #[wasm_bindgen(js_name = eventOldest)]
    #[must_use]
    pub fn event_oldest(&self) -> usize {
        self.machine.events().oldest
    }

    /// Each event's cycle number, as `u64`s.
    #[wasm_bindgen(js_name = eventCyclesPtr)]
    #[must_use]
    pub fn event_cycles_ptr(&self) -> *const u64 {
        self.machine.events().cycles.as_ptr()
    }

    /// Each event's scanline, as `u16`s.
    #[wasm_bindgen(js_name = eventScanlinesPtr)]
    #[must_use]
    pub fn event_scanlines_ptr(&self) -> *const u16 {
        self.machine.events().scanlines.as_ptr()
    }

    /// Each event's dot, as `u16`s.
    #[wasm_bindgen(js_name = eventDotsPtr)]
    #[must_use]
    pub fn event_dots_ptr(&self) -> *const u16 {
        self.machine.events().dots.as_ptr()
    }

    /// Whether rendering was enabled at each event, as bytes of 0 or 1.
    #[wasm_bindgen(js_name = eventRenderingPtr)]
    #[must_use]
    pub fn event_rendering_ptr(&self) -> *const u8 {
        self.machine.events().rendering.as_ptr().cast()
    }

    /// Each event's address, as `u16`s.
    #[wasm_bindgen(js_name = eventAddrsPtr)]
    #[must_use]
    pub fn event_addrs_ptr(&self) -> *const u16 {
        self.machine.events().addrs.as_ptr()
    }

    /// Each event's data byte.
    #[wasm_bindgen(js_name = eventDataPtr)]
    #[must_use]
    pub fn event_data_ptr(&self) -> *const u8 {
        self.machine.events().data.as_ptr()
    }

    /// Each event's kind, as the bytes of `nes_trace::AccessKind`, numbered
    /// in the order it declares them.
    #[wasm_bindgen(js_name = eventKindsPtr)]
    #[must_use]
    pub fn event_kinds_ptr(&self) -> *const u8 {
        self.machine.events().kinds.as_ptr().cast()
    }

    /// Where each read of program ROM landed in it, or `0xFFFFFFFF`
    /// (`nes_trace::NOT_ROM`) for any other event.
    #[wasm_bindgen(js_name = eventRomOffsetsPtr)]
    #[must_use]
    pub fn event_rom_offsets_ptr(&self) -> *const u32 {
        self.machine.events().rom_offsets.as_ptr()
    }

    /// How many instructions are recorded this frame.
    #[wasm_bindgen(js_name = stepCount)]
    #[must_use]
    pub fn step_count(&self) -> usize {
        self.machine.steps().cycles.len()
    }

    /// The cycle each instruction started on, as `u64`s.
    #[wasm_bindgen(js_name = stepCyclesPtr)]
    #[must_use]
    pub fn step_cycles_ptr(&self) -> *const u64 {
        self.machine.steps().cycles.as_ptr()
    }

    /// The program counter at each instruction, as `u16`s.
    #[wasm_bindgen(js_name = stepPcsPtr)]
    #[must_use]
    pub fn step_pcs_ptr(&self) -> *const u16 {
        self.machine.steps().pcs.as_ptr()
    }

    /// The accumulator at each instruction.
    #[wasm_bindgen(js_name = stepAPtr)]
    #[must_use]
    pub fn step_a_ptr(&self) -> *const u8 {
        self.machine.steps().a.as_ptr()
    }

    /// The X register at each instruction.
    #[wasm_bindgen(js_name = stepXPtr)]
    #[must_use]
    pub fn step_x_ptr(&self) -> *const u8 {
        self.machine.steps().x.as_ptr()
    }

    /// The Y register at each instruction.
    #[wasm_bindgen(js_name = stepYPtr)]
    #[must_use]
    pub fn step_y_ptr(&self) -> *const u8 {
        self.machine.steps().y.as_ptr()
    }

    /// The stack pointer at each instruction.
    #[wasm_bindgen(js_name = stepSPtr)]
    #[must_use]
    pub fn step_s_ptr(&self) -> *const u8 {
        self.machine.steps().s.as_ptr()
    }

    /// The status flags at each instruction.
    #[wasm_bindgen(js_name = stepPPtr)]
    #[must_use]
    pub fn step_p_ptr(&self) -> *const u8 {
        self.machine.steps().p.as_ptr()
    }

    /// Loads ld65 debug information (`--dbgfile`) for the running program.
    ///
    /// # Errors
    ///
    /// Fails if `text` is not ld65 debug information.
    #[wasm_bindgen(js_name = loadDebugInfo)]
    pub fn load_debug_info(&mut self, text: &str) -> Result<(), JsError> {
        Ok(self.machine.load_debug_info(text)?)
    }

    /// The source files the debug information names; empty without any.
    #[wasm_bindgen(js_name = sourceFiles)]
    #[must_use]
    pub fn source_files(&self) -> Vec<SourceFileInfo> {
        self.machine
            .debug_info()
            .map(|info| {
                info.files()
                    .iter()
                    .map(|file| SourceFileInfo {
                        name: file.name.clone(),
                        size: file.size,
                        has_lines: file.has_lines,
                    })
                    .collect()
            })
            .unwrap_or_default()
    }

    /// The source line that produced a byte: the one at `rom_offset` in
    /// program ROM if given, else the one at CPU address `addr`.
    #[must_use]
    pub fn locate(&self, addr: u16, rom_offset: Option<u32>) -> Option<SourceLocation> {
        let line = self.machine.debug_info()?.locate(place(addr, rom_offset))?;
        Some(SourceLocation {
            file: u32::try_from(line.file).ok()?,
            line: line.line,
        })
    }

    /// Every place whose byte the given source line produced.
    #[wasm_bindgen(js_name = placesOf)]
    #[must_use]
    pub fn places_of(&self, file: u32, line: u32) -> SourcePlaces {
        let (Some(info), Ok(file)) = (self.machine.debug_info(), usize::try_from(file)) else {
            return SourcePlaces::default();
        };
        let mut places = SourcePlaces::default();
        for place in info.places_of(SourceLine { file, line }) {
            match place {
                Place::Rom(offset) => places.rom_offsets.push(offset),
                Place::Cpu(addr) => places.addresses.push(addr),
            }
        }
        places
    }

    /// A name for a byte, found as [`locate`](Self::locate) finds it: the
    /// I/O register there, or the program's label for it, as in `nmi+17`.
    #[wasm_bindgen(js_name = placeName)]
    #[must_use]
    pub fn place_name(&self, addr: u16, rom_offset: Option<u32>) -> Option<String> {
        place_name(place(addr, rom_offset), self.machine.debug_info())
    }
}

/// The place of a byte JavaScript names by CPU address and, for program ROM,
/// ROM offset.
fn place(addr: u16, rom_offset: Option<u32>) -> Place {
    rom_offset.map_or(Place::Cpu(addr), Place::Rom)
}

/// A size of, or offset into, cartridge memory, as JavaScript reads it.
/// The largest supported cartridges hold 512 KiB.
fn memory_len_u32(len: usize) -> u32 {
    u32::try_from(len).unwrap_or(u32::MAX)
}

/// A count within one frame, as JavaScript reads it. A frame has about
/// 30,000 CPU cycles and 90,000 PPU dots, far below `u32::MAX`.
fn frame_count_u32(count: u64) -> u32 {
    u32::try_from(count).unwrap_or(u32::MAX)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn version_matches_manifest() {
        assert_eq!(version(), env!("CARGO_PKG_VERSION"));
    }

    #[test]
    fn opcode_table_follows_the_decoder() {
        let table = opcode_table();
        assert_eq!(table.len(), 256);
        let lda = &table[0xBD];
        assert_eq!((lda.mnemonic.as_str(), lda.mode.as_str()), ("LDA", "abs,X"));
        assert!(lda.official);
        assert!(!table[0x02].official, "a JAM");
    }
}
