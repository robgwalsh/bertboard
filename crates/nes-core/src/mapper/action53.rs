//! Action 53 (mapper 28): a multicart board whose CPLD can play the part of
//! many simpler boards, so that games written for NROM, CNROM, BNROM, UNROM
//! and AOROM share one ROM.
//!
//! A write to `$5000`–`$5FFF` picks a register (bit 7 for the supervisor's
//! pair, bit 0 for which of the pair); a write to `$8000`–`$FFFF` sets it:
//!
//! | Select | Register   | Bits                                                        |
//! |--------|------------|-------------------------------------------------------------|
//! | `$00`  | CHR bank   | 1–0 pick the 8 KiB of CHR RAM; 4 is the mirroring bit       |
//! | `$01`  | Inner bank | 3–0 pick the program bank; 4 is the mirroring bit           |
//! | `$80`  | Mode       | 1–0 mirroring, 3–2 program bank mode, 5–4 outer bank size   |
//! | `$81`  | Outer bank | 7–0 pick the 32 KiB the outer bank size leaves to it        |
//!
//! Program bank mode 0 and 1 switch 32 KiB at `$8000`; mode 2 fixes the
//! bottom half of the outer bank at `$8000` (as mapper 180) and mode 3 the
//! top half at `$C000` (as mapper 2). The outer bank size (32, 64, 128 or
//! 256 KiB) says how many of the low bits of the program address come from
//! the inner bank rather than the outer. A fixed half always behaves as if
//! the size were 32 KiB. Mirroring is 1-screen (lower or upper), vertical or
//! horizontal; while it is 1-screen, bit 4 of a write to the CHR or inner
//! bank register sets its low bit, as AOROM's register does.
//!
//! At power-on the last 16 KiB of program ROM is at `$C000`. Nothing else
//! is specified, so the registers start with the last bank fixed and the
//! mirroring the header gives. Reset leaves them alone. The board has no
//! bus conflicts, no program RAM and no IRQ.
//!
//! References:
//! - <https://www.nesdev.org/wiki/Action_53_mapper>

use super::{Banking, MapperError, check_sizes};
use crate::cartridge::Mirroring;
use crate::inspect::MapperRegister;
use serde::{Deserialize, Serialize};

const PRG_BANK_LEN: usize = 16 * 1024;
const CHR_BANK_LEN: usize = 8 * 1024;
/// Character RAM on a board whose header does not say how much.
pub(super) const CHR_RAM_LEN: usize = 32 * 1024;

/// Which register `$5000` last selected.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Select {
    ChrBank,
    InnerBank,
    Mode,
    OuterBank,
}

impl Select {
    /// The register a write to `$5000`–`$5FFF` picks, if the board has it.
    fn of(data: u8) -> Option<Self> {
        match data & 0b1000_0011 {
            0x00 => Some(Self::ChrBank),
            0x01 => Some(Self::InnerBank),
            0x80 => Some(Self::Mode),
            0x81 => Some(Self::OuterBank),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct Action53 {
    prg_banks: usize,
    chr_banks: usize,
    select: u8,
    chr_bank: u8,
    inner_bank: u8,
    mode: u8,
    outer_bank: u8,
}

impl Action53 {
    pub(super) fn new(
        prg_len: usize,
        chr_len: usize,
        mirroring: Mirroring,
    ) -> Result<Self, MapperError> {
        let (prg_banks, chr_banks) =
            check_sizes("Action 53", prg_len, PRG_BANK_LEN, chr_len, CHR_BANK_LEN)?;
        let mirroring_bits = match mirroring {
            Mirroring::Vertical => 0b10,
            _ => 0b11,
        };
        Ok(Self {
            prg_banks,
            chr_banks,
            select: 0,
            chr_bank: 0,
            inner_bank: 0,
            // Program bank mode 3 fixes the top 16 KiB of the outer bank,
            // which the outer bank's value of $FF makes the last in the ROM.
            mode: 0b00_11_00 | mirroring_bits,
            outer_bank: 0xFF,
        })
    }

    fn mirroring_mode(&self) -> u8 {
        self.mode & 0b11
    }

    /// Sets the mirroring mode's low bit from bit 4 of a write to the CHR
    /// or inner bank register, if the mirroring is 1-screen.
    fn set_one_screen(&mut self, data: u8) {
        if self.mirroring_mode() < 2 {
            self.mode = (self.mode & !1) | ((data >> 4) & 1);
        }
    }

    /// The 16 KiB bank of program ROM at `$8000` (`upper` false) or `$C000`.
    fn prg_bank(&self, upper: bool) -> usize {
        let outer = usize::from(self.outer_bank) << 1;
        let inner = usize::from(self.inner_bank);
        let size = (self.mode >> 4) & 0b11;
        let bank = match (self.mode >> 2) & 0b11 {
            2 if !upper => outer,
            3 if upper => outer | 1,
            2 | 3 => {
                let inner_bits = (1_usize << (size + 1)) - 1;
                (outer & !inner_bits) | (inner & inner_bits)
            }
            _ => {
                let inner_bits = (1_usize << size) - 1;
                (outer & !((inner_bits << 1) | 1))
                    | ((inner & inner_bits) << 1)
                    | usize::from(upper)
            }
        };
        bank % self.prg_banks
    }
}

impl Banking for Action53 {
    fn prg_offset(&self, addr: u16) -> usize {
        self.prg_bank(addr >= 0xC000) * PRG_BANK_LEN + usize::from(addr & 0x3FFF)
    }

    fn chr_offset(&self, addr: u16) -> usize {
        (usize::from(self.chr_bank & 0b11) % self.chr_banks) * CHR_BANK_LEN + usize::from(addr)
    }

    fn write_register(&mut self, _addr: u16, data: u8) {
        match Select::of(self.select) {
            Some(Select::ChrBank) => {
                self.chr_bank = data;
                self.set_one_screen(data);
            }
            Some(Select::InnerBank) => {
                self.inner_bank = data;
                self.set_one_screen(data);
            }
            Some(Select::Mode) => self.mode = data & 0b11_1111,
            Some(Select::OuterBank) => self.outer_bank = data,
            None => {}
        }
    }

    fn low_write(&mut self, addr: u16, data: u8) {
        if (0x5000..0x6000).contains(&addr) {
            self.select = data;
        }
    }

    fn mirroring(&self) -> Mirroring {
        match self.mirroring_mode() {
            0 => Mirroring::SingleScreenLower,
            1 => Mirroring::SingleScreenUpper,
            2 => Mirroring::Vertical,
            _ => Mirroring::Horizontal,
        }
    }

    fn registers(&self) -> Vec<MapperRegister> {
        vec![
            MapperRegister::new("Register select", self.select),
            MapperRegister::new("CHR bank", self.chr_bank),
            MapperRegister::new("Inner bank", self.inner_bank),
            MapperRegister::new("Mode", self.mode),
            MapperRegister::new("Outer bank", self.outer_bank),
        ]
    }
}

#[cfg(test)]
mod tests {
    use super::super::tests::{chr_kib, image, mapper, prg_kib};
    use super::{Action53, Mirroring};
    use crate::mapper::Mapper;

    /// Sets the register `$5000` picks with `select` to `data`.
    fn set(board: &mut Mapper, select: u8, data: u8) {
        board.cpu_write(0x5000, select);
        board.cpu_write(0x8000, data);
    }

    /// A 512 KiB board with CHR RAM.
    fn board() -> Mapper {
        mapper(&image(28, 512 * 1024, 0, 0))
    }

    fn screens(board: &Mapper, mirroring: Mirroring) -> bool {
        board.inspect().pages == [0, 1, 2, 3].map(|quadrant| mirroring.page(quadrant))
    }

    #[test]
    fn powers_on_with_the_last_bank_at_c000() {
        let board = board();
        assert_eq!(prg_kib(&board, 0xC000), 496);
        assert_eq!(prg_kib(&board, 0xFFFF), 511);
    }

    #[test]
    fn switches_32_kib_in_modes_0_and_1() {
        let mut board = board();
        for mode in [0x00, 0x04] {
            set(&mut board, 0x80, mode);
            set(&mut board, 0x81, 0x00);
            set(&mut board, 0x01, 5);
            assert_eq!(
                prg_kib(&board, 0x8000),
                0,
                "32 KiB outer bank: inner ignored"
            );
            set(&mut board, 0x81, 0x0A);
            assert_eq!(prg_kib(&board, 0x8000), 320);
            assert_eq!(prg_kib(&board, 0xC000), 336);
        }
        set(&mut board, 0x80, 0x20);
        set(&mut board, 0x81, 0x00);
        set(&mut board, 0x01, 5);
        assert_eq!(prg_kib(&board, 0x8000), 32, "128 KiB outer: inner bits 1-0");
        assert_eq!(prg_kib(&board, 0xC000), 48);
        set(&mut board, 0x81, 0x08);
        assert_eq!(prg_kib(&board, 0x8000), 288, "outer bits 2-0 are ignored");
    }

    #[test]
    fn fixed_halves_follow_the_outer_bank_whatever_its_size() {
        let mut board = board();
        set(&mut board, 0x81, 0x03);
        set(&mut board, 0x01, 2);
        // Mode 3, 128 KiB outer: switched half at $8000, fixed top at $C000.
        set(&mut board, 0x80, 0x2C);
        assert_eq!(prg_kib(&board, 0x8000), 16 * 2);
        assert_eq!(prg_kib(&board, 0xC000), 16 * 7);
        // Mode 2: fixed bottom at $8000, switched half at $C000.
        set(&mut board, 0x80, 0x28);
        assert_eq!(prg_kib(&board, 0x8000), 16 * 6);
        assert_eq!(prg_kib(&board, 0xC000), 16 * 2);
        // 32 KiB outer: the inner bank's low bit chooses the half.
        set(&mut board, 0x80, 0x08);
        set(&mut board, 0x01, 1);
        assert_eq!(prg_kib(&board, 0xC000), 16 * 7);
    }

    #[test]
    fn banks_past_the_end_wrap() {
        let mut board = mapper(&image(28, 64 * 1024, 0, 0));
        set(&mut board, 0x80, 0x00);
        set(&mut board, 0x81, 0xFF);
        assert_eq!(prg_kib(&board, 0x8000), 32);
    }

    #[test]
    fn switches_8_kib_of_chr_ram() {
        let mut board = board();
        set(&mut board, 0x00, 2);
        assert_eq!(chr_kib(&board, 0x0000), 16);
        assert_eq!(chr_kib(&board, 0x1FFF), 23);
        board.chr_write(0x0123, 0x5A);
        set(&mut board, 0x00, 0);
        assert_eq!(board.chr_read(0x0123), 0);
        set(&mut board, 0x00, 2);
        assert_eq!(board.chr_read(0x0123), 0x5A);
    }

    #[test]
    fn mirroring_comes_from_the_mode_and_the_one_screen_bits() {
        let mut board = board();
        set(&mut board, 0x80, 0x02);
        assert!(screens(&board, Mirroring::Vertical));
        set(&mut board, 0x80, 0x03);
        assert!(screens(&board, Mirroring::Horizontal));
        set(&mut board, 0x80, 0x00);
        assert!(screens(&board, Mirroring::SingleScreenLower));
        set(&mut board, 0x00, 0x10);
        assert!(screens(&board, Mirroring::SingleScreenUpper));
        set(&mut board, 0x01, 0x00);
        assert!(screens(&board, Mirroring::SingleScreenLower));
        set(&mut board, 0x80, 0x02);
        set(&mut board, 0x01, 0x10);
        assert!(screens(&board, Mirroring::Vertical), "bit 4 is ignored");
    }

    #[test]
    fn the_header_sets_the_first_mirroring() {
        let vertical = mapper(&image(28, 512 * 1024, 0, 1));
        assert!(screens(&vertical, Mirroring::Vertical));
        let horizontal = mapper(&image(28, 512 * 1024, 0, 0));
        assert!(screens(&horizontal, Mirroring::Horizontal));
    }

    #[test]
    fn registers_that_the_board_lacks_ignore_writes() {
        let mut board = board();
        set(&mut board, 0x01, 3);
        set(&mut board, 0x02, 9);
        set(&mut board, 0x82, 9);
        let registers = board.inspect().registers;
        assert_eq!(registers[2].value, 3);
        assert_eq!(registers[4].value, 0xFF);
    }

    #[test]
    fn rejects_program_roms_that_are_not_whole_banks() {
        assert!(Action53::new(10_000, 8 * 1024, Mirroring::Vertical).is_err());
    }
}
