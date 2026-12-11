//! MMC2 (mapper 9, the PxROM boards): character banks switched by what the
//! PPU draws.
//!
//! Program ROM is an 8 KiB window at `$8000` (chosen by `$A000`) and the last
//! three 8 KiB banks. Each half of the pattern tables has two 4 KiB banks
//! (`$B000`/`$C000` for `$0000`, `$D000`/`$E000` for `$1000`) and a latch
//! that picks between them ([`ChrLatches`]); fetching `$0FD8` or `$0FE8`
//! flips the first, and anything in `$1FD8`–`$1FDF` or `$1FE8`–`$1FEF` the
//! second. `$F000` bit 0 sets mirroring (0 vertical, 1 horizontal).
//!
//! Reference: <https://www.nesdev.org/wiki/MMC2>

use super::chr_latch::{CHR_BANK_LEN, ChrLatches, FirstLatch};
use super::{Banking, MapperError, check_sizes};
use crate::cartridge::Mirroring;
use crate::inspect::MapperRegister;
use serde::{Deserialize, Serialize};

const PRG_BANK_LEN: usize = 8 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct Mmc2 {
    prg_banks: usize,
    chr_banks: usize,
    prg_bank: u8,
    latches: ChrLatches,
    mirroring: Mirroring,
}

impl Mmc2 {
    pub(super) fn new(
        prg_len: usize,
        chr_len: usize,
        mirroring: Mirroring,
    ) -> Result<Self, MapperError> {
        let (prg_banks, chr_banks) =
            check_sizes("MMC2", prg_len, PRG_BANK_LEN, chr_len, CHR_BANK_LEN)?;
        if prg_banks < 4 {
            return Err(MapperError::PrgRomSize {
                board: "MMC2",
                len: prg_len,
            });
        }
        Ok(Self {
            prg_banks,
            chr_banks,
            prg_bank: 0,
            latches: ChrLatches::new(FirstLatch::Exact),
            mirroring,
        })
    }
}

impl Banking for Mmc2 {
    fn prg_offset(&self, addr: u16) -> usize {
        let bank = match (addr >> 13) & 0b11 {
            0 => usize::from(self.prg_bank & 0x0F) % self.prg_banks,
            window => self.prg_banks - 4 + usize::from(window),
        };
        bank * PRG_BANK_LEN + usize::from(addr & 0x1FFF)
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
    fn switches_8000_and_fixes_the_last_three_banks() {
        let mut mmc2 = mapper(&image(9, 128 * 1024, 128 * 1024, 0));
        mmc2.cpu_write(0xA000, 2);
        let windows = [0x8000, 0xA000, 0xC000, 0xE000].map(|a| prg_kib(&mmc2, a));
        assert_eq!(windows, [16, 104, 112, 120]);
    }

    #[test]
    fn tiles_fd_and_fe_flip_the_latches_after_their_fetch() {
        let mut mmc2 = mapper(&image(9, 128 * 1024, 128 * 1024, 0));
        for (addr, bank) in [(0xB000, 1), (0xC000, 2), (0xD000, 3), (0xE000, 4)] {
            mmc2.cpu_write(addr, bank);
        }
        assert_eq!((chr_kib(&mmc2, 0x0000), chr_kib(&mmc2, 0x1000)), (8, 16));
        assert_eq!(
            mmc2.chr_read(0x0FD8),
            11,
            "the fetch itself uses the old bank"
        );
        mmc2.ppu_bus(0x0FD8);
        assert_eq!(chr_kib(&mmc2, 0x0000), 4);
        mmc2.ppu_bus(0x0FD9);
        assert_eq!(
            chr_kib(&mmc2, 0x0000),
            4,
            "only $0FD8 flips the first latch"
        );
        mmc2.ppu_bus(0x1FDB);
        assert_eq!(chr_kib(&mmc2, 0x1000), 12);
        mmc2.ppu_bus(0x1FEF);
        assert_eq!(chr_kib(&mmc2, 0x1000), 16);
        mmc2.ppu_bus(0x2FD8);
        assert_eq!(chr_kib(&mmc2, 0x0000), 4, "nametable fetches flip nothing");
    }
}
