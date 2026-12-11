//! The character latches of the MMC2 and MMC4: each half of the pattern
//! tables has two 4 KiB banks and a latch that picks between them, flipped
//! by the PPU fetching tile `$FD` or `$FE`.
//!
//! A fetch from `$xFD8`–`$xFDF` sets a half's latch to `$FD`, and one from
//! `$xFE8`–`$xFEF` to `$FE`. The MMC2 is pickier for the first half: only
//! `$0FD8` and `$0FE8` themselves flip it. The new bank takes effect after
//! the fetch that flips it, so a game can change a big picture's tiles
//! part-way across a scanline.
//!
//! References:
//! - <https://www.nesdev.org/wiki/MMC2>
//! - <https://www.nesdev.org/wiki/MMC4>

use crate::inspect::MapperRegister;
use serde::{Deserialize, Serialize};

/// Bytes in each of the latches' banks.
pub(super) const CHR_BANK_LEN: usize = 4 * 1024;

/// Which fetches flip the first half's latch.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub(super) enum FirstLatch {
    /// Only `$0FD8` and `$0FE8` (MMC2).
    Exact,
    /// Anything in `$0FD8`–`$0FDF` and `$0FE8`–`$0FEF` (MMC4).
    Ranges,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct ChrLatches {
    /// For each half of the pattern tables, its banks when the latch holds
    /// `$FD` and when it holds `$FE`.
    banks: [[u8; 2]; 2],
    /// For each half, whether the latch holds `$FE`.
    fe: [bool; 2],
    first: FirstLatch,
}

impl ChrLatches {
    pub(super) fn new(first: FirstLatch) -> Self {
        Self {
            banks: [[0; 2]; 2],
            fe: [true; 2],
            first,
        }
    }

    /// The 4 KiB bank (all five bits written) that `addr` (`$0000`–`$1FFF`)
    /// reads now.
    pub(super) fn bank(&self, addr: u16) -> u8 {
        let half = usize::from(addr >= 0x1000);
        self.banks[half][usize::from(self.fe[half])] & 0x1F
    }

    /// Sets the bank `half` (0 or 1) shows while its latch holds `$FE` (or
    /// `$FD` when `fe` is false).
    pub(super) fn set_bank(&mut self, half: usize, fe: bool, data: u8) {
        self.banks[half & 1][usize::from(fe)] = data;
    }

    /// The PPU has just fetched `addr`.
    pub(super) fn watch(&mut self, addr: u16) {
        let exact = self.first == FirstLatch::Exact && addr < 0x1000;
        if addr >= 0x2000 || (exact && addr & 0x0007 != 0) {
            return;
        }
        let tile = addr & 0x0FF8;
        let half = usize::from(addr & 0x1000 != 0);
        match tile {
            0x0FD8 => self.fe[half] = false,
            0x0FE8 => self.fe[half] = true,
            _ => {}
        }
    }

    /// The four bank registers and the two latches, by NESdev's names.
    pub(super) fn registers(&self) -> [MapperRegister; 6] {
        let banks = self.banks;
        let latch = |fe: bool| if fe { 0xFE_u8 } else { 0xFD };
        [
            MapperRegister::new("CHR bank 0 FD", banks[0][0]),
            MapperRegister::new("CHR bank 0 FE", banks[0][1]),
            MapperRegister::new("CHR bank 1 FD", banks[1][0]),
            MapperRegister::new("CHR bank 1 FE", banks[1][1]),
            MapperRegister::new("Latch 0", latch(self.fe[0])),
            MapperRegister::new("Latch 1", latch(self.fe[1])),
        ]
    }
}
