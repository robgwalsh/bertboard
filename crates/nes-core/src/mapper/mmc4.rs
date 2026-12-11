//! MMC4 (mapper 10, the FxROM boards): the MMC2's character latches, with
//! 16 KiB program banks and RAM at `$6000`.
//!
//! Program ROM is a 16 KiB window at `$8000` (chosen by `$A000`, bits 0–3)
//! and the last 16 KiB, fixed at `$C000`. Character memory works as on the
//! MMC2 ([`ChrLatches`]), except that both latches flip on any fetch in
//! `$xFD8`–`$xFDF` or `$xFE8`–`$xFEF`. `$F000` bit 0 sets mirroring
//! (0 vertical, 1 horizontal).
//!
//! Reference: <https://www.nesdev.org/wiki/MMC4>

use super::chr_latch::{CHR_BANK_LEN, ChrLatches, FirstLatch};
use super::{Banking, MapperError, check_sizes};
use crate::cartridge::Mirroring;
use crate::inspect::MapperRegister;
use serde::{Deserialize, Serialize};

const PRG_BANK_LEN: usize = 16 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct Mmc4 {
    prg_banks: usize,
    chr_banks: usize,
    prg_bank: u8,
    latches: ChrLatches,
    mirroring: Mirroring,
}

impl Mmc4 {
    pub(super) fn new(
        prg_len: usize,
        chr_len: usize,
        mirroring: Mirroring,
    ) -> Result<Self, MapperError> {
        let (prg_banks, chr_banks) =
            check_sizes("MMC4", prg_len, PRG_BANK_LEN, chr_len, CHR_BANK_LEN)?;
        if prg_banks < 2 {
            return Err(MapperError::PrgRomSize {
                board: "MMC4",
                len: prg_len,
            });
        }
        Ok(Self {
            prg_banks,
            chr_banks,
            prg_bank: 0,
            latches: ChrLatches::new(FirstLatch::Ranges),
            mirroring,
        })
    }
}

impl Banking for Mmc4 {
    fn prg_offset(&self, addr: u16) -> usize {
        let bank = if addr < 0xC000 {
            usize::from(self.prg_bank & 0x0F) % self.prg_banks
        } else {
            self.prg_banks - 1
        };
        bank * PRG_BANK_LEN + usize::from(addr & 0x3FFF)
    }

    fn chr_offset(&self, addr: u16) -> usize {
        let bank = usize::from(self.latches.bank(addr));
        bank % self.chr_banks * CHR_BANK_LEN + usize::from(addr & 0x0FFF)
    }

    fn write_register(&mut self, addr: u16, data: u8) {
        match addr & 0xF000 {
            0xA000 => self.prg_bank = data,
            0xB000 => self.latches.set_bank(0, false, data),
            0xC000 => self.latches.set_bank(0, true, data),
            0xD000 => self.latches.set_bank(1, false, data),
            0xE000 => self.latches.set_bank(1, true, data),
            0xF000 => {
                self.mirroring = if data & 1 == 0 {
                    Mirroring::Vertical
                } else {
                    Mirroring::Horizontal
                };
            }
            _ => {}
        }
    }

    fn registers(&self) -> Vec<MapperRegister> {
        [MapperRegister::new("PRG bank", self.prg_bank)]
            .into_iter()
            .chain(self.latches.registers())
            .collect()
    }

    fn mirroring(&self) -> Mirroring {
        self.mirroring
    }

    fn ppu_bus(&mut self, addr: u16) {
        self.latches.watch(addr);
    }
}

#[cfg(test)]
mod tests {
    use super::super::tests::{chr_kib, image, mapper, prg_kib};

    #[test]
    fn switches_16_kib_at_8000_and_fixes_the_last() {
        let mut mmc4 = mapper(&image(10, 128 * 1024, 64 * 1024, 0));
        mmc4.cpu_write(0xA000, 0x13);
        let windows = [0x8000, 0xBFFF, 0xC000, 0xFFFF].map(|a| prg_kib(&mmc4, a));
        assert_eq!(windows, [48, 63, 112, 127], "only bits 0-3 count");
        mmc4.cpu_write(0x6000, 0x5A);
        assert_eq!(mmc4.cpu_read(0x6000), Some(0x5A), "RAM at $6000");
    }

    #[test]
    fn both_latches_flip_on_a_range_of_fetches() {
        let mut mmc4 = mapper(&image(10, 128 * 1024, 64 * 1024, 0));
        for (addr, bank) in [(0xB000, 1), (0xC000, 2), (0xD000, 3), (0xE000, 4)] {
            mmc4.cpu_write(addr, bank);
        }
        mmc4.ppu_bus(0x0FDB);
        assert_eq!(chr_kib(&mmc4, 0x0000), 4, "unlike the MMC2's first latch");
        mmc4.ppu_bus(0x0FEF);
        assert_eq!(chr_kib(&mmc4, 0x0000), 8);
        mmc4.ppu_bus(0x1FD8);
        assert_eq!(chr_kib(&mmc4, 0x1000), 12);
    }
}
