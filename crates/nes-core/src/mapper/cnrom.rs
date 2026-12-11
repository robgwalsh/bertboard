//! CNROM (mapper 3): program ROM as on NROM, and an 8 KiB window of
//! character ROM that any write to `$8000`–`$FFFF` switches.
//!
//! Reference: <https://www.nesdev.org/wiki/CNROM>

use super::{Banking, MapperError, check_sizes};
use crate::cartridge::Mirroring;
use crate::inspect::MapperRegister;
use serde::{Deserialize, Serialize};

const PRG_BANK_LEN: usize = 16 * 1024;
const CHR_BANK_LEN: usize = 8 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct Cnrom {
    prg_len: usize,
    chr_banks: usize,
    bank: usize,
    mirroring: Mirroring,
}

impl Cnrom {
    pub(super) fn new(
        prg_len: usize,
        chr_len: usize,
        mirroring: Mirroring,
    ) -> Result<Self, MapperError> {
        let (prg_banks, chr_banks) =
            check_sizes("CNROM", prg_len, PRG_BANK_LEN, chr_len, CHR_BANK_LEN)?;
        if prg_banks > 2 {
            return Err(MapperError::PrgRomSize {
                board: "CNROM",
                len: prg_len,
            });
        }
        Ok(Self {
            prg_len,
            chr_banks,
            bank: 0,
            mirroring,
        })
    }
}

impl Banking for Cnrom {
    fn prg_offset(&self, addr: u16) -> usize {
        usize::from(addr - 0x8000) % self.prg_len
    }

    fn chr_offset(&self, addr: u16) -> usize {
        self.bank * CHR_BANK_LEN + usize::from(addr)
    }

    fn write_register(&mut self, _addr: u16, data: u8) {
        self.bank = usize::from(data) % self.chr_banks;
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
    use super::super::tests::{chr_kib, image, mapper};

    #[test]
    fn switches_all_8_kib_of_character_rom() {
        let mut cnrom = mapper(&image(3, 32 * 1024, 32 * 1024, 0));
        assert_eq!(chr_kib(&cnrom, 0x1FFF), 7);
        cnrom.cpu_write(0x8000, 2);
        assert_eq!(chr_kib(&cnrom, 0x0000), 16);
        assert_eq!(cnrom.chr_read(0x1C00), 23);
    }
}
