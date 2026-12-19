//! A whole console: a CPU running against a board.

use crate::board::Board;
use crate::bus::Bus;
use crate::cartridge::Cartridge;
use crate::cpu::{Cpu, CpuError};
use crate::inspect::ChipState;
use crate::mapper::MapperError;
use crate::ppu::Frame;
use crate::state::{self, StateError};

/// A powered-on NES with a cartridge plugged in.
///
/// The CPU runs against `B`, which is the [`Board`] itself or something that
/// wraps one, such as a bus that records every cycle for a debugger.
#[derive(Debug, Clone)]
pub struct Nes<B = Board> {
    cpu: Cpu,
    bus: B,
}

impl Nes {
    /// Plugs `cartridge` in and switches the console on, which runs the CPU's
    /// reset sequence.
    ///
    /// # Errors
    ///
    /// Returns a [`MapperError`] if the cartridge cannot be plugged in.
    pub fn new(cartridge: Cartridge) -> Result<Self, MapperError> {
        Ok(Self::with_bus(Board::new(cartridge)?))
    }
}

impl<B: Bus + AsRef<Board> + AsMut<Board>> Nes<B> {
    /// Switches on a console whose CPU runs against `bus`, which runs the
    /// CPU's reset sequence through it.
    pub fn with_bus(mut bus: B) -> Self {
        let mut cpu = Cpu::new();
        cpu.reset(&mut bus);
        Self { cpu, bus }
    }

    /// Presses the reset button. The PPU and APU reset, then the CPU runs its
    /// reset sequence and starts the program again from the reset vector.
    /// RAM, the cartridge (with its banks and save) and the controllers keep
    /// their state, so games can tell a reset from power-on.
    ///
    /// Reference: <https://www.nesdev.org/wiki/CPU_power_up_state>
    pub fn reset(&mut self) {
        self.bus.as_mut().reset();
        self.cpu.reset(&mut self.bus);
    }

    /// Freezes the whole console as bytes: a save state, to bring back with
    /// [`load_state`](Self::load_state). The cartridge's ROM is left out.
    #[must_use]
    pub fn save_state(&self) -> Vec<u8> {
        state::save(&self.cpu, self.board())
    }

    /// Brings back a state from [`save_state`](Self::save_state), of this
    /// game. Where the sound goes is kept as it is.
    ///
    /// # Errors
    ///
    /// Returns a [`StateError`] if `bytes` are not a save state of this
    /// format and game; the console is left as it was.
    pub fn load_state(&mut self, bytes: &[u8]) -> Result<(), StateError> {
        let (cpu, board) = state::load(bytes, self.board().cartridge_fingerprint())?;
        self.cpu = cpu;
        self.board_mut().restore(board);
        Ok(())
    }

    /// Executes one CPU instruction (or interrupt, or DMA), with the PPU
    /// keeping pace.
    ///
    /// # Errors
    ///
    /// Returns a [`CpuError`] if the CPU jams on one of the opcodes that lock it up.
    pub fn step(&mut self) -> Result<(), CpuError> {
        self.cpu.step(&mut self.bus)
    }

    /// Runs until the PPU finishes its next picture.
    ///
    /// # Errors
    ///
    /// Returns a [`CpuError`] if the CPU jams on one of the opcodes that lock it up.
    pub fn run_frame(&mut self) -> Result<(), CpuError> {
        self.run_frame_with(|_| {})
    }

    /// Runs until the PPU finishes its next picture, showing the CPU to
    /// `before_step` before each instruction, for example to log registers.
    ///
    /// # Errors
    ///
    /// Returns a [`CpuError`] if the CPU jams on one of the opcodes that lock it up.
    pub fn run_frame_with(&mut self, mut before_step: impl FnMut(&Cpu)) -> Result<(), CpuError> {
        let frame = self.board().ppu().frame_count();
        while self.board().ppu().frame_count() == frame {
            before_step(&self.cpu);
            self.step()?;
        }
        Ok(())
    }

    /// The last finished picture.
    #[must_use]
    pub fn frame(&self) -> &Frame {
        self.board().ppu().frame()
    }

    /// The CPU.
    #[must_use]
    pub fn cpu(&self) -> &Cpu {
        &self.cpu
    }

    /// Everything inside the chips now, for tools that show it.
    #[must_use]
    pub fn inspect(&self) -> ChipState {
        let board = self.board();
        ChipState {
            cpu: self.cpu.inspect(),
            ppu: board.ppu().inspect(),
            apu: board.apu_state(),
            mapper: board.mapper_state(),
            pads: board.pad_states(),
            ram: board.ram().into(),
            nametables: board.nametable_view(),
            patterns: board.pattern_tables(),
            picture_patterns: board.picture_patterns(),
            sprite_patterns: board.sprite_patterns(),
            vectors: board.vectors(),
        }
    }

    /// The board, with the PPU, memory and controllers.
    #[must_use]
    pub fn board(&self) -> &Board {
        self.bus.as_ref()
    }

    /// The board, mutably: for example to press buttons.
    pub fn board_mut(&mut self) -> &mut Board {
        self.bus.as_mut()
    }

    /// The bus the CPU runs against.
    #[must_use]
    pub fn bus(&self) -> &B {
        &self.bus
    }

    /// The bus the CPU runs against, mutably.
    pub fn bus_mut(&mut self) -> &mut B {
        &mut self.bus
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::cartridge::Mirroring;

    /// An NROM cartridge whose program is `JMP $8000` and whose vectors all
    /// point at it.
    fn spin_cartridge() -> Cartridge {
        let mut prg = vec![0xEA; 0x4000];
        prg[..3].copy_from_slice(&[0x4C, 0x00, 0x80]);
        prg[0x3FFA..].copy_from_slice(&[0x00, 0x80, 0x00, 0x80, 0x00, 0x80]);
        Cartridge::new(prg, vec![0; 0x2000], 0, Mirroring::Horizontal)
    }

    /// An NROM cartridge with character RAM whose program keeps the RAM, the
    /// PPU, its character RAM and the APU busy, so a state has plenty in it.
    fn busy_cartridge(prg_fill: u8) -> Cartridge {
        let mut prg = vec![prg_fill; 0x4000];
        let program = [
            0xE6, 0x10, // INC $10
            0xA5, 0x10, // LDA $10
            0x8D, 0x02, 0x40, // STA $4002
            0x8D, 0x06, 0x20, // STA $2006
            0x8D, 0x07, 0x20, // STA $2007
            0x4C, 0x00, 0x80, // JMP $8000
        ];
        prg[..program.len()].copy_from_slice(&program);
        prg[0x3FFA..].copy_from_slice(&[0x00, 0x80, 0x00, 0x80, 0x00, 0x80]);
        Cartridge::new(prg, Vec::new(), 0, Mirroring::Horizontal)
    }

    fn run_frames(nes: &mut Nes, frames: usize) {
        for _ in 0..frames {
            nes.run_frame().expect("the test program never jams");
        }
    }

    #[test]
    fn a_loaded_state_carries_on_exactly_as_the_original() {
        let mut nes = Nes::new(busy_cartridge(0xEA)).expect("an NROM cartridge");
        run_frames(&mut nes, 3);
        let state = nes.save_state();
        run_frames(&mut nes, 3);
        let carried_on = nes.save_state();

        let mut restored = Nes::new(busy_cartridge(0xEA)).expect("an NROM cartridge");
        restored.load_state(&state).expect("a state of this game");
        assert_eq!(restored.save_state(), state);
        run_frames(&mut restored, 3);
        assert_eq!(restored.save_state(), carried_on);
        assert_eq!(restored.frame().pixels(), nes.frame().pixels());
    }

    #[test]
    fn states_leave_the_rom_out() {
        let nes = Nes::new(busy_cartridge(0xEA)).expect("an NROM cartridge");
        let len = nes.save_state().len();
        // The picture (61,440 bytes), character RAM (8 KiB), work RAM and
        // nametables (2 KiB each) and PRG RAM (8 KiB) are nearly all of it.
        assert!((80_000..90_000).contains(&len), "{len} bytes");
    }

    #[test]
    fn loading_refuses_states_it_cannot_use_and_changes_nothing() {
        let mut nes = Nes::new(busy_cartridge(0xEA)).expect("an NROM cartridge");
        run_frames(&mut nes, 1);
        let state = nes.save_state();
        let mut other = Nes::new(busy_cartridge(0x00)).expect("an NROM cartridge");
        assert_eq!(other.load_state(&state), Err(StateError::OtherCartridge));

        let before = nes.save_state();
        assert_eq!(nes.load_state(b"not a state"), Err(StateError::NotAState));
        let mut newer = state.clone();
        // The version follows the four magic bytes, as a one-byte varint.
        newer[4] = 4;
        assert_eq!(
            nes.load_state(&newer),
            Err(StateError::Version { found: 4 })
        );
        assert!(matches!(
            nes.load_state(&state[..state.len() / 2]),
            Err(StateError::Malformed { .. })
        ));
        assert_eq!(nes.save_state(), before);
    }

    #[test]
    fn run_frame_stops_when_a_picture_is_finished() {
        let mut nes = Nes::new(spin_cartridge()).expect("an NROM cartridge");
        nes.run_frame().expect("the test program never jams");
        assert_eq!(nes.board().ppu().frame_count(), 1);
        nes.run_frame().expect("the test program never jams");
        assert_eq!(nes.board().ppu().frame_count(), 2);
    }

    #[test]
    fn run_frame_with_sees_every_instruction() {
        let mut nes = Nes::new(spin_cartridge()).expect("an NROM cartridge");
        // Power-on starts at the top of a picture, so the first frame is short.
        nes.run_frame().expect("the test program never jams");
        let mut pcs = Vec::new();
        nes.run_frame_with(|cpu| pcs.push(cpu.regs.pc))
            .expect("the test program never jams");
        assert!(pcs.iter().all(|&pc| pc == 0x8000));
        // JMP takes 3 cycles and a frame is about 29,781 cycles.
        assert!((9_926..=9_928).contains(&pcs.len()), "{} steps", pcs.len());
    }
}
