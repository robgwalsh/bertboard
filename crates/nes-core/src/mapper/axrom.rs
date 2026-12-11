//! AxROM (mapper 7): a 32 KiB window of program ROM, and one nametable for
//! the whole screen, both chosen by a write to `$8000`–`$FFFF`: bits 0–2 pick
//! the bank, bit 4 the half of nametable RAM. Character memory is 8 KiB of RAM.
//!
//! Reference: <https://www.nesdev.org/wiki/AxROM>

use super::{Banking, MapperError, check_sizes};
use crate::cartridge::Mirroring;
use crate::inspect::MapperRegister;
use serde::{Deserialize, Serialize};

const PRG_BANK_LEN: usize = 32 * 1024;
const CHR_LEN: usize = 8 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct Axrom {
    prg_banks: usize,
    /// The last value written: the bank and the nametable.
    register: u8,
}

impl Axrom {
    pub(super) fn new(prg_len: usize, chr_len: usize) -> Result<Self, MapperError> {
        let (prg_banks, _) = check_sizes("AxROM", prg_len, PRG_BANK_LEN, chr_len, CHR_LEN)?;
        // The register is unknown at power-on; games start from a stub in
        // every bank. Start in the last, like the MMC-based boards.
        let register = u8::try_from(prg_banks - 1).unwrap_or(u8::MAX) & 0b0111;
        Ok(Self {
            prg_banks,
            register,
        })
    }
}

impl Banking for Axrom {
    fn prg_offset(&self, addr: u16) -> usize {
        let bank = usize::from(self.register & 0b0111) % self.prg_banks;
        bank * PRG_BANK_LEN + usize::from(addr & 0x7FFF)
    }

    fn chr_offset(&self, addr: u16) -> usize {
        usize::from(addr)
    }

    fn write_register(&mut self, _addr: u16, data: u8) {
        self.register = data;
    }

    fn registers(&self) -> Vec<MapperRegister> {
        vec![MapperRegister::new("Bank select", self.register)]
    }

    fn mirroring(&self) -> Mirroring {
        if self.register & 0b0001_0000 == 0 {
            Mirroring::SingleScreenLower
        } else {
            Mirroring::SingleScreenUpper
        }
    }
}

#[cfg(test)]
mod tests {
    use super::super::tests::{image, mapper, prg_kib};

    #[test]
    fn switches_32_kib_and_the_screen_nametable() {
        let mut axrom = mapper(&image(7, 128 * 1024, 0, 0));
        assert_eq!(prg_kib(&axrom, 0x8000), 96, "starts in the last bank");
        axrom.cpu_write(0x8000, 0b0001_0001);
        assert_eq!(prg_kib(&axrom, 0x8000), 32);
        assert_eq!(prg_kib(&axrom, 0xFFFF), 63);
        assert_eq!(axrom.nametable_index(0x2000), 0x400);
        assert_eq!(axrom.nametable_index(0x2C05), 0x405);
        axrom.cpu_write(0x8000, 0);
        assert_eq!(axrom.nametable_index(0x2405), 0x005);
    }
}
