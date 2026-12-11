//! NROM (mapper 0): program ROM wired straight to `$8000`–`$FFFF`, with no
//! bank switching.
//!
//! - NROM-128 boards carry 16 KiB of program ROM, which appears twice because
//!   address line A14 is not connected; NROM-256 boards carry 32 KiB.
//! - The PPU sees 8 KiB of character ROM, or character RAM.
//! - A solder pad picks horizontal or vertical nametable mirroring.
//!
//! Reference: <https://www.nesdev.org/wiki/NROM>

use super::{Banking, MapperError};
use crate::cartridge::Mirroring;
use serde::{Deserialize, Serialize};

const NROM_128_PRG_LEN: usize = 16 * 1024;
const NROM_256_PRG_LEN: usize = 32 * 1024;
const CHR_LEN: usize = 8 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct Nrom {
    /// The program ROM's length, which `$8000`–`$FFFF` repeats.
    prg_len: usize,
    mirroring: Mirroring,
}

impl Nrom {
    pub(super) fn new(
        prg_len: usize,
        chr_len: usize,
        mirroring: Mirroring,
    ) -> Result<Self, MapperError> {
        if prg_len != NROM_128_PRG_LEN && prg_len != NROM_256_PRG_LEN {
            return Err(MapperError::PrgRomSize {
                board: "NROM",
                len: prg_len,
            });
        }
        // More character RAM than the PPU can see is allowed (a NES 2.0
        // header may say so); only the first 8 KiB is reachable.
        if chr_len < CHR_LEN {
            return Err(MapperError::ChrSize {
                board: "NROM",
                len: chr_len,
            });
        }
        Ok(Self { prg_len, mirroring })
    }
}

impl Banking for Nrom {
    fn prg_offset(&self, addr: u16) -> usize {
        usize::from(addr - 0x8000) % self.prg_len
    }

    fn chr_offset(&self, addr: u16) -> usize {
        usize::from(addr)
    }

    fn write_register(&mut self, _addr: u16, _data: u8) {}

    fn mirroring(&self) -> Mirroring {
        self.mirroring
    }
}

#[cfg(test)]
mod tests {
    use super::super::tests::{image, mapper, prg_kib};
    use super::super::{Cartridge, Mapper};
    use super::*;

    #[test]
    fn nrom_128_appears_twice_and_nrom_256_fills_the_window() {
        let nrom_128 = mapper(&image(0, NROM_128_PRG_LEN, CHR_LEN, 0));
        assert_eq!(prg_kib(&nrom_128, 0x8123), 0);
        assert_eq!(prg_kib(&nrom_128, 0xC123), 0);
        assert_eq!(prg_kib(&nrom_128, 0xFFFF), 15);

        let nrom_256 = mapper(&image(0, NROM_256_PRG_LEN, CHR_LEN, 0));
        assert_eq!(prg_kib(&nrom_256, 0xC123), 16);
        assert_eq!(nrom_256.cpu_read(0xFC00), Some(31));
    }

    #[test]
    fn rejects_sizes_nrom_boards_do_not_come_in() {
        let new = |prg_len, chr_len| {
            Mapper::new(Cartridge::from_ines(&image(0, prg_len, chr_len, 0)).unwrap())
        };
        assert_eq!(
            new(3 * NROM_128_PRG_LEN, CHR_LEN).unwrap_err(),
            MapperError::PrgRomSize {
                board: "NROM",
                len: 3 * NROM_128_PRG_LEN
            }
        );
        assert!(new(NROM_128_PRG_LEN, 2 * CHR_LEN).is_ok());
    }
}
