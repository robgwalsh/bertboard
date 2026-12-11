//! Sunsoft FME-7 (mapper 69, with the 5A and 5B that share its number): four
//! 8 KiB windows of program ROM, eight 1 KiB windows of character ROM, a
//! switchable window at `$6000` and a counter of CPU cycles that raises an
//! IRQ.
//!
//! A write to `$8000`–`$9FFF` picks a command (bits 3–0), and a write to
//! `$A000`–`$BFFF` gives it its parameter:
//!
//! | Command | Parameter                                                         |
//! |---------|-------------------------------------------------------------------|
//! | `$0`–`$7` | The 1 KiB character bank at `$0000`, `$0400`, … `$1C00`        |
//! | `$8`    | `$6000`: bits 5–0 bank, bit 6 RAM (else ROM), bit 7 RAM enabled   |
//! | `$9`–`$B` | The 8 KiB program banks at `$8000`, `$A000` and `$C000`        |
//! | `$C`    | Mirroring: 0 vertical (CIRAM A10 from PPU A10), 1 horizontal, 2 and 3 one screen |
//! | `$D`    | IRQ control: bit 0 enables the IRQ, bit 7 the counter; acknowledges |
//! | `$E`/`$F` | The low and high byte of the IRQ counter                       |
//!
//! `$E000`–`$FFFF` holds the last bank of program ROM. A `$6000` window
//! that selects RAM while RAM is disabled answers nothing, so the bus is
//! left open. While the counter is enabled it falls by one every CPU
//! cycle; when it wraps from `$0000` to `$FFFF` with the IRQ enabled, /IRQ
//! goes low until a write to command `$D` acknowledges it. The counter has
//! no reload latch.
//!
//! Not modelled: the 5B's sound, as the core has no expansion audio, and
//! the FME-7's /EXT IRQ input, which no cartridge used. Writes to
//! `$C000`–`$FFFF`, which the 5B decodes for its sound, are ignored.
//!
//! References:
//! - <https://www.nesdev.org/wiki/Sunsoft_FME-7>

use super::{Banking, MapperError, check_sizes};
use crate::cartridge::Mirroring;
use crate::inspect::MapperRegister;
use serde::{Deserialize, Serialize};

const PRG_BANK_LEN: usize = 8 * 1024;
const CHR_BANK_LEN: usize = 1024;
const BANK_MASK: u8 = 0b0011_1111;
const RAM_SELECT: u8 = 0b0100_0000;
const RAM_ENABLE: u8 = 0b1000_0000;
const COUNTER_ENABLE: u8 = 0b1000_0000;
const IRQ_ENABLE: u8 = 0b0000_0001;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct Fme7 {
    prg_banks: usize,
    chr_banks: usize,
    /// The command `$8000` last chose: four bits.
    command: u8,
    chr: [u8; 8],
    /// Command `$8`'s parameter for `$6000`, then commands `$9`–`$B`'s banks.
    prg: [u8; 4],
    mirroring: Mirroring,
    irq_enabled: bool,
    counting: bool,
    counter: u16,
    /// Whether the board holds /IRQ low.
    irq: bool,
}

impl Fme7 {
    pub(super) fn new(prg_len: usize, chr_len: usize) -> Result<Self, MapperError> {
        let (prg_banks, chr_banks) =
            check_sizes("FME-7", prg_len, PRG_BANK_LEN, chr_len, CHR_BANK_LEN)?;
        Ok(Self {
            prg_banks,
            chr_banks,
            command: 0,
            chr: [0; 8],
            prg: [0; 4],
            mirroring: Mirroring::Vertical,
            irq_enabled: false,
            counting: false,
            counter: 0,
            irq: false,
        })
    }

    fn command_parameter(&mut self, data: u8) {
        match self.command {
            0..=7 => self.chr[usize::from(self.command)] = data,
            8..=11 => self.prg[usize::from(self.command - 8)] = data,
            0xC => {
                self.mirroring = match data & 0b11 {
                    0 => Mirroring::Vertical,
                    1 => Mirroring::Horizontal,
                    2 => Mirroring::SingleScreenLower,
                    _ => Mirroring::SingleScreenUpper,
                };
            }
            0xD => {
                self.irq = false;
                self.irq_enabled = data & IRQ_ENABLE != 0;
                self.counting = data & COUNTER_ENABLE != 0;
            }
            0xE => self.counter = u16::from_le_bytes([data, self.counter.to_le_bytes()[1]]),
            _ => self.counter = u16::from_le_bytes([self.counter.to_le_bytes()[0], data]),
        }
    }

    fn prg_rom_bank(&self, bank: u8) -> usize {
        usize::from(bank & BANK_MASK) % self.prg_banks
    }
}

impl Banking for Fme7 {
    fn prg_offset(&self, addr: u16) -> usize {
        let bank = match (addr - 0x8000) >> 13 {
            slot @ 0..=2 => self.prg_rom_bank(self.prg[usize::from(slot) + 1]),
            _ => self.prg_banks - 1,
        };
        bank * PRG_BANK_LEN + usize::from(addr & 0x1FFF)
    }

    fn low_prg_offset(&self, addr: u16) -> Option<usize> {
        (self.prg[0] & RAM_SELECT == 0)
            .then(|| self.prg_rom_bank(self.prg[0]) * PRG_BANK_LEN + usize::from(addr & 0x1FFF))
    }

    fn chr_offset(&self, addr: u16) -> usize {
        let window = usize::from(addr >> 10);
        (usize::from(self.chr[window]) % self.chr_banks) * CHR_BANK_LEN + usize::from(addr & 0x3FF)
    }

    fn prg_ram_offset(&self, addr: u16) -> Option<usize> {
        let window = self.prg[0];
        (window & RAM_SELECT != 0 && window & RAM_ENABLE != 0)
            .then(|| usize::from(window & BANK_MASK) * PRG_BANK_LEN + usize::from(addr & 0x1FFF))
    }

    fn write_register(&mut self, addr: u16, data: u8) {
        match addr & 0xE000 {
            0x8000 => self.command = data & 0x0F,
            0xA000 => self.command_parameter(data),
            _ => {}
        }
    }

    fn mirroring(&self) -> Mirroring {
        self.mirroring
    }

    fn cpu_cycle(&mut self) {
        if self.counting {
            let (counter, wrapped) = self.counter.overflowing_sub(1);
            self.counter = counter;
            if wrapped && self.irq_enabled {
                self.irq = true;
            }
        }
    }

    fn irq(&self) -> bool {
        self.irq
    }

    fn registers(&self) -> Vec<MapperRegister> {
        const CHR_NAMES: [&str; 8] = [
            "CHR 0", "CHR 1", "CHR 2", "CHR 3", "CHR 4", "CHR 5", "CHR 6", "CHR 7",
        ];
        const PRG_NAMES: [&str; 4] = ["PRG $6000", "PRG $8000", "PRG $A000", "PRG $C000"];
        let mirroring: u8 = match self.mirroring {
            Mirroring::Vertical => 0,
            Mirroring::Horizontal => 1,
            Mirroring::SingleScreenLower => 2,
            _ => 3,
        };
        let control = (u8::from(self.counting) << 7) | u8::from(self.irq_enabled);
        [MapperRegister::new("Command", self.command)]
            .into_iter()
            .chain(
                CHR_NAMES
                    .iter()
                    .zip(self.chr)
                    .map(|(&name, value)| MapperRegister::new(name, value)),
            )
            .chain(
                PRG_NAMES
                    .iter()
                    .zip(self.prg)
                    .map(|(&name, value)| MapperRegister::new(name, value)),
            )
            .chain([
                MapperRegister::new("Mirroring", mirroring),
                MapperRegister::new("IRQ control", control),
                MapperRegister::new("IRQ counter", self.counter),
            ])
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::super::tests::{chr_kib, image, mapper, prg_kib};
    use crate::cartridge::Mirroring;
    use crate::mapper::Mapper;

    /// Runs command `command` with `parameter`.
    fn command(board: &mut Mapper, command: u8, parameter: u8) {
        board.cpu_write(0x8000, command);
        board.cpu_write(0xA000, parameter);
    }

    fn board() -> Mapper {
        mapper(&image(69, 128 * 1024, 64 * 1024, 0))
    }

    fn cycles(board: &mut Mapper, count: u32) {
        for _ in 0..count {
            board.cpu_cycle();
        }
    }

    #[test]
    fn switches_three_program_windows_and_fixes_the_last() {
        let mut board = board();
        command(&mut board, 9, 3);
        command(&mut board, 0xA, 4);
        command(&mut board, 0xB, 21);
        assert_eq!(prg_kib(&board, 0x8000), 24);
        assert_eq!(prg_kib(&board, 0xA000), 32);
        assert_eq!(prg_kib(&board, 0xDFFF), 47);
        assert_eq!(prg_kib(&board, 0xE000), 120);
        assert_eq!(prg_kib(&board, 0xFFFF), 127);
    }

    #[test]
    fn switches_eight_character_windows() {
        let mut board = board();
        for window in 0..8_u8 {
            command(&mut board, window, 10 + window);
        }
        assert_eq!(chr_kib(&board, 0x0000), 10);
        assert_eq!(chr_kib(&board, 0x1C00), 17);
        assert_eq!(chr_kib(&board, 0x13FF), 14);
    }

    #[test]
    fn the_window_at_6000_is_rom_or_enabled_ram() {
        let mut board = board();
        command(&mut board, 8, 5);
        assert_eq!(board.cpu_read(0x6000), Some(40), "bank 5 of ROM");
        board.cpu_write(0x6000, 0x77);
        assert_eq!(board.save_ram_writes(), 0, "ROM takes no writes");

        command(&mut board, 8, 0b1100_0001);
        board.cpu_write(0x6001, 0x77);
        assert_eq!(board.cpu_read(0x6001), Some(0x77));

        command(&mut board, 8, 0b0100_0001);
        assert_eq!(board.cpu_read(0x6001), None, "RAM disabled: open bus");
        board.cpu_write(0x6001, 0x11);
        command(&mut board, 8, 0b1100_0001);
        assert_eq!(board.cpu_read(0x6001), Some(0x77));
    }

    #[test]
    fn mirroring_has_four_settings() {
        let mut board = board();
        let screens = |board: &Mapper, mirroring: Mirroring| {
            board.inspect().pages == [0, 1, 2, 3].map(|quadrant| mirroring.page(quadrant))
        };
        for (value, mirroring) in [
            (0, Mirroring::Vertical),
            (1, Mirroring::Horizontal),
            (2, Mirroring::SingleScreenLower),
            (3, Mirroring::SingleScreenUpper),
        ] {
            command(&mut board, 0xC, value);
            assert!(screens(&board, mirroring), "{value}");
        }
    }

    #[test]
    fn the_counter_raises_an_irq_when_it_wraps() {
        let mut board = board();
        command(&mut board, 0xE, 2);
        command(&mut board, 0xF, 0);
        command(&mut board, 0xD, 0x81);
        cycles(&mut board, 2);
        assert!(!board.irq(), "$0000 so far");
        cycles(&mut board, 1);
        assert!(board.irq(), "wrapped to $FFFF");
        assert_eq!(board.inspect().registers.last().unwrap().value, 0xFFFF);
        command(&mut board, 0xD, 0x81);
        assert!(!board.irq(), "any write to $D acknowledges");
    }

    #[test]
    fn the_counter_obeys_its_two_enables() {
        let mut board = board();
        command(&mut board, 0xE, 0);
        command(&mut board, 0xD, 0x01);
        cycles(&mut board, 5);
        assert_eq!(
            board.inspect().registers.last().unwrap().value,
            0,
            "not counting"
        );
        command(&mut board, 0xD, 0x80);
        cycles(&mut board, 1);
        assert!(!board.irq(), "wrapped with the IRQ disabled");
        assert_eq!(board.inspect().registers.last().unwrap().value, 0xFFFF);
        command(&mut board, 0xE, 0x34);
        command(&mut board, 0xF, 0x12);
        assert_eq!(board.inspect().registers.last().unwrap().value, 0x1234);
    }

    #[test]
    fn writes_above_c000_are_ignored() {
        let mut board = board();
        command(&mut board, 9, 3);
        board.cpu_write(0xC000, 9);
        board.cpu_write(0xE000, 0x0F);
        assert_eq!(prg_kib(&board, 0x8000), 24);
    }
}
