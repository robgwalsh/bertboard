//! CPROM (mapper 13): 32 KiB of program ROM, unswitched, and 16 KiB of
//! character RAM, of which the first 4 KiB is always at `$0000` and any
//! 4 KiB can be at `$1000`, chosen by bits 0–1 of a write to
//! `$8000`–`$FFFF`. Only Videomation used it, to give its drawing program
//! more tiles to paint into than 8 KiB of pattern memory holds.
//!
//! Reference: <https://www.nesdev.org/wiki/CPROM>

use super::{Banking, MapperError, check_sizes};
use crate::cartridge::Mirroring;
use crate::inspect::MapperRegister;
use serde::{Deserialize, Serialize};

const PRG_LEN: usize = 32 * 1024;
const CHR_BANK_LEN: usize = 4 * 1024;
/// Character RAM on CPROM boards: two 8 KiB chips.
pub(super) const CHR_RAM_LEN: usize = 16 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct Cprom {
    chr_banks: usize,
    bank: u8,
    mirroring: Mirroring,
}

impl Cprom {
    pub(super) fn new(
        prg_len: usize,
        chr_len: usize,
        mirroring: Mirroring,
    ) -> Result<Self, MapperError> {
        let (prg_banks, chr_banks) = check_sizes("CPROM", prg_len, PRG_LEN, chr_len, CHR_BANK_LEN)?;
        if prg_banks > 1 {
            return Err(MapperError::PrgRomSize {
                board: "CPROM",
                len: prg_len,
            });
        }
        Ok(Self {
            chr_banks,
            bank: 0,
            mirroring,
        })
    }
}

impl Banking for Cprom {
    fn prg_offset(&self, addr: u16) -> usize {
        usize::from(addr & 0x7FFF)
    }

    fn chr_offset(&self, addr: u16) -> usize {
        let bank = if addr < 0x1000 {
            0
        } else {
            usize::from(self.bank & 0b11) % self.chr_banks
        };
        bank * CHR_BANK_LEN + usize::from(addr & 0x0FFF)
    }

    fn write_register(&mut self, _addr: u16, data: u8) {
        self.bank = data;
    }

    fn registers(&self) -> Vec<MapperRegister> {
        vec![MapperRegister::new("Bank select", self.bank)]
    }

    fn mirroring(&self) -> Mirroring {
        self.mirroring
    }
}

#[cfg(test)]
mod tests {
    use super::super::tests::{chr_kib, image, mapper};

    #[test]
    fn switches_4_kib_of_its_16_kib_of_ram_at_1000() {
        let mut cprom = mapper(&image(13, 32 * 1024, 0, 0));
        assert_eq!(cprom.info().chr_ram_len, 16 * 1024);
        cprom.chr_write(0x1005, 0x77);
        cprom.cpu_write(0x8000, 3);
        assert_eq!((chr_kib(&cprom, 0x0FFF), chr_kib(&cprom, 0x1000)), (3, 12));
        cprom.chr_write(0x1005, 0x33);
        cprom.cpu_write(0x8000, 0);
        assert_eq!(cprom.chr_read(0x1005), 0x77, "the first bank kept its byte");
        assert_eq!(cprom.chr_read(0x0005), 0x77, "and $0000 shows bank 0 too");
    }
}
