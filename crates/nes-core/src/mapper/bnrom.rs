//! Mapper 34: two unrelated boards that switch 32 KiB of program ROM.
//!
//! - **BNROM** (Nintendo's, and Irem's I-IM): a write to `$8000`–`$FFFF`
//!   picks the 32 KiB bank; character memory is 8 KiB, unswitched.
//! - **NINA-001** (American Video Entertainment's): registers sit in the
//!   last three bytes of the RAM at `$6000`, and each write goes to the RAM
//!   as well. `$7FFD` bit 0 picks the 32 KiB bank; `$7FFE` and `$7FFF`
//!   (bits 0–3) pick 4 KiB of character ROM for `$0000` and `$1000`.
//!
//! NES 2.0 tells them apart by submapper (1 NINA-001, 2 BNROM). Without one,
//! as NESdev advises, more than 8 KiB of character ROM means NINA-001.
//!
//! Reference: <https://www.nesdev.org/wiki/INES_Mapper_034>

use super::{Banking, MapperError, check_sizes};
use crate::cartridge::Mirroring;
use crate::inspect::MapperRegister;
use serde::{Deserialize, Serialize};

const PRG_BANK_LEN: usize = 32 * 1024;
const BNROM_CHR_LEN: usize = 8 * 1024;
const NINA_CHR_BANK_LEN: usize = 4 * 1024;

/// Which of the two boards this is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub(super) enum Wiring {
    Bnrom,
    Nina001,
}

impl Wiring {
    /// The board a cartridge's header asks for.
    pub(super) fn of(submapper: Option<u8>, chr_rom_len: usize) -> Self {
        match submapper {
            Some(1) => Self::Nina001,
            Some(2) => Self::Bnrom,
            _ if chr_rom_len > BNROM_CHR_LEN => Self::Nina001,
            _ => Self::Bnrom,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct Bnrom {
    wiring: Wiring,
    prg_banks: usize,
    chr_banks: usize,
    prg_bank: u8,
    /// NINA-001's 4 KiB character banks for `$0000` and `$1000`.
    chr_bank: [u8; 2],
    mirroring: Mirroring,
}

impl Bnrom {
    pub(super) fn new(
        wiring: Wiring,
        prg_len: usize,
        chr_len: usize,
        mirroring: Mirroring,
    ) -> Result<Self, MapperError> {
        let (board, chr_bank_len) = match wiring {
            Wiring::Bnrom => ("BNROM", BNROM_CHR_LEN),
            Wiring::Nina001 => ("NINA-001", NINA_CHR_BANK_LEN),
        };
        let (prg_banks, chr_banks) =
            check_sizes(board, prg_len, PRG_BANK_LEN, chr_len, chr_bank_len)?;
        Ok(Self {
            wiring,
            prg_banks,
            chr_banks,
            prg_bank: 0,
            chr_bank: [0; 2],
            mirroring,
        })
    }

    pub(super) fn wiring(&self) -> Wiring {
        self.wiring
    }
}

impl Banking for Bnrom {
    fn prg_offset(&self, addr: u16) -> usize {
        usize::from(self.prg_bank) % self.prg_banks * PRG_BANK_LEN + usize::from(addr & 0x7FFF)
    }

    fn chr_offset(&self, addr: u16) -> usize {
        match self.wiring {
            Wiring::Bnrom => usize::from(addr),
            Wiring::Nina001 => {
                let bank = self.chr_bank[usize::from(addr >= 0x1000)];
                usize::from(bank & 0x0F) % self.chr_banks * NINA_CHR_BANK_LEN
                    + usize::from(addr & 0x0FFF)
            }
        }
    }

    fn write_register(&mut self, _addr: u16, data: u8) {
        if self.wiring == Wiring::Bnrom {
            self.prg_bank = data;
        }
    }

    fn low_write(&mut self, addr: u16, data: u8) {
        if self.wiring != Wiring::Nina001 {
            return;
        }
        match addr {
            0x7FFD => self.prg_bank = data & 1,
            0x7FFE => self.chr_bank[0] = data,
            0x7FFF => self.chr_bank[1] = data,
            _ => {}
        }
    }

    fn registers(&self) -> Vec<MapperRegister> {
        match self.wiring {
            Wiring::Bnrom => vec![MapperRegister::new("Bank select", self.prg_bank)],
            Wiring::Nina001 => vec![
                MapperRegister::new("PRG bank", self.prg_bank),
                MapperRegister::new("CHR bank 0", self.chr_bank[0]),
                MapperRegister::new("CHR bank 1", self.chr_bank[1]),
            ],
        }
    }

    fn mirroring(&self) -> Mirroring {
        self.mirroring
    }
}

#[cfg(test)]
mod tests {
    use super::super::tests::{chr_kib, image, mapper, prg_kib};

    #[test]
    fn bnrom_switches_32_kib_from_writes_to_rom() {
        let mut bnrom = mapper(&image(34, 128 * 1024, 0, 0));
        assert_eq!(bnrom.info().board, "BNROM");
        bnrom.cpu_write(0x8000, 2);
        assert_eq!(prg_kib(&bnrom, 0x8000), 64);
        bnrom.cpu_write(0x7FFD, 1);
        assert_eq!(prg_kib(&bnrom, 0x8000), 64, "BNROM has no registers in RAM");
    }

    #[test]
    fn nina_001_switches_from_the_top_of_its_ram() {
        let mut nina = mapper(&image(34, 64 * 1024, 64 * 1024, 0));
        assert_eq!(nina.info().board, "NINA-001");
        nina.cpu_write(0x8000, 1);
        assert_eq!(prg_kib(&nina, 0x8000), 0, "NINA-001 ignores writes to ROM");
        nina.cpu_write(0x7FFD, 1);
        nina.cpu_write(0x7FFE, 5);
        nina.cpu_write(0x7FFF, 15);
        assert_eq!(prg_kib(&nina, 0x8000), 32);
        assert_eq!((chr_kib(&nina, 0x0000), chr_kib(&nina, 0x1FFF)), (20, 63));
        assert_eq!(nina.cpu_read(0x7FFE), Some(5), "the RAM keeps the write");
    }
}
