//! UxROM (mapper 2): a 16 KiB window of program ROM at `$8000` that any
//! write to `$8000`–`$FFFF` switches, and the last 16 KiB fixed at `$C000`.
//! Character memory is 8 KiB, almost always RAM; mirroring is soldered.
//!
//! Mapper 180 is the same board with an AND gate where UxROM has an OR
//! gate, which turns it upside down: the first 16 KiB is fixed at `$8000`
//! and the window is at `$C000`. Only Crazy Climber used it.
//!
//! References:
//! - <https://www.nesdev.org/wiki/UxROM>
//! - <https://www.nesdev.org/wiki/INES_Mapper_180>

use super::{Banking, MapperError, check_sizes};
use crate::cartridge::Mirroring;
use crate::inspect::MapperRegister;
use serde::{Deserialize, Serialize};

const PRG_BANK_LEN: usize = 16 * 1024;
const CHR_LEN: usize = 8 * 1024;

/// Which half of the program window is fixed.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub(super) enum Fixed {
    /// The last bank, at `$C000` (UxROM, with a 74HC32).
    Last,
    /// The first bank, at `$8000` (mapper 180, with a 74HC08).
    First,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct Uxrom {
    prg_banks: usize,
    fixed: Fixed,
    /// The bank in the switched half.
    bank: usize,
    mirroring: Mirroring,
}

impl Uxrom {
    pub(super) fn new(
        fixed: Fixed,
        prg_len: usize,
        chr_len: usize,
        mirroring: Mirroring,
    ) -> Result<Self, MapperError> {
        let (prg_banks, _) = check_sizes("UxROM", prg_len, PRG_BANK_LEN, chr_len, CHR_LEN)?;
        Ok(Self {
            prg_banks,
            fixed,
            bank: 0,
            mirroring,
        })
    }

    pub(super) fn fixed(&self) -> Fixed {
        self.fixed
    }
}

impl Banking for Uxrom {
    fn prg_offset(&self, addr: u16) -> usize {
        let bank = match (self.fixed, addr < 0xC000) {
            (Fixed::Last, true) | (Fixed::First, false) => self.bank,
            (Fixed::Last, false) => self.prg_banks - 1,
            (Fixed::First, true) => 0,
        };
        bank * PRG_BANK_LEN + usize::from(addr & 0x3FFF)
    }

    fn chr_offset(&self, addr: u16) -> usize {
        usize::from(addr)
    }

    fn write_register(&mut self, _addr: u16, data: u8) {
        self.bank = usize::from(data) % self.prg_banks;
    }

    fn registers(&self) -> Vec<MapperRegister> {
        vec![MapperRegister::new(
            "Bank",
            u16::try_from(self.bank).unwrap_or(u16::MAX),
        )]
    }

    fn mirroring(&self) -> Mirroring {
        self.mirroring
    }
}

#[cfg(test)]
mod tests {
    use super::super::tests::{image, mapper, prg_kib};

    #[test]
    fn switches_8000_and_fixes_the_last_bank_at_c000() {
        let mut uxrom = mapper(&image(2, 128 * 1024, 0, 0));
        assert_eq!(prg_kib(&uxrom, 0x8000), 0);
        assert_eq!(prg_kib(&uxrom, 0xC000), 112);
        uxrom.cpu_write(0xFFF0, 3);
        assert_eq!(prg_kib(&uxrom, 0x8000), 48);
        assert_eq!(prg_kib(&uxrom, 0xBFFF), 63);
        assert_eq!(prg_kib(&uxrom, 0xFFFF), 127);
        uxrom.cpu_write(0x8000, 9);
        assert_eq!(prg_kib(&uxrom, 0x8000), 16, "bank 9 of 8 wraps to 1");
    }

    #[test]
    fn mapper_180_fixes_the_first_bank_and_switches_c000() {
        let mut unrom = mapper(&image(180, 128 * 1024, 0, 0));
        assert_eq!((prg_kib(&unrom, 0x8000), prg_kib(&unrom, 0xC000)), (0, 0));
        unrom.cpu_write(0x8000, 5);
        assert_eq!(prg_kib(&unrom, 0xBFFF), 15);
        assert_eq!(prg_kib(&unrom, 0xC000), 80);
    }
}
