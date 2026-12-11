//! Camerica and Codemasters' boards (mapper 71, the BF909x chips): UxROM's
//! layout, with the bank register at `$C000`–`$FFFF` only.
//!
//! A write to `$C000`–`$FFFF` puts that 16 KiB bank (bits 0–3) at `$8000`;
//! the last 16 KiB is fixed at `$C000`. Fire Hawk's BF9097 adds a register
//! at `$8000`–`$9FFF` whose bit 4 picks which half of nametable RAM fills
//! the screen. NES 2.0 marks Fire Hawk with submapper 1; without one, as
//! FCEUX does, the cartridge keeps its soldered mirroring until something is
//! written to `$9000`–`$9FFF`, which only Fire Hawk does (Micro Machines and
//! others write 0 to `$8000` at start-up, which must change nothing).
//!
//! Reference: <https://www.nesdev.org/wiki/INES_Mapper_071>

use super::{Banking, MapperError, check_sizes};
use crate::cartridge::Mirroring;
use crate::inspect::MapperRegister;
use serde::{Deserialize, Serialize};

const PRG_BANK_LEN: usize = 16 * 1024;
const CHR_LEN: usize = 8 * 1024;
/// The NES 2.0 submapper of Fire Hawk's board.
const FIRE_HAWK: u8 = 1;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct Camerica {
    prg_banks: usize,
    bank: u8,
    /// Whether all of `$8000`–`$9FFF` sets mirroring (Fire Hawk, by its
    /// submapper), rather than only `$9000`–`$9FFF`.
    fire_hawk: bool,
    mirroring: Mirroring,
}

impl Camerica {
    pub(super) fn new(
        prg_len: usize,
        chr_len: usize,
        submapper: Option<u8>,
        mirroring: Mirroring,
    ) -> Result<Self, MapperError> {
        let (prg_banks, _) = check_sizes("Camerica", prg_len, PRG_BANK_LEN, chr_len, CHR_LEN)?;
        Ok(Self {
            prg_banks,
            bank: 0,
            fire_hawk: submapper == Some(FIRE_HAWK),
            mirroring,
        })
    }
}

impl Banking for Camerica {
    fn prg_offset(&self, addr: u16) -> usize {
        let bank = if addr < 0xC000 {
            usize::from(self.bank & 0x0F) % self.prg_banks
        } else {
            self.prg_banks - 1
        };
        bank * PRG_BANK_LEN + usize::from(addr & 0x3FFF)
    }

    fn chr_offset(&self, addr: u16) -> usize {
        usize::from(addr)
    }

    fn write_register(&mut self, addr: u16, data: u8) {
        match addr {
            0xC000.. => self.bank = data,
            0x9000..=0x9FFF => self.set_screen(data),
            0x8000..=0x8FFF if self.fire_hawk => self.set_screen(data),
            _ => {}
        }
    }

    fn registers(&self) -> Vec<MapperRegister> {
        vec![MapperRegister::new("PRG bank", self.bank)]
    }

    fn mirroring(&self) -> Mirroring {
        self.mirroring
    }
}

impl Camerica {
    fn set_screen(&mut self, data: u8) {
        self.mirroring = if data & 0x10 == 0 {
            Mirroring::SingleScreenLower
        } else {
            Mirroring::SingleScreenUpper
        };
    }
}

#[cfg(test)]
mod tests {
    use super::super::tests::{image, mapper, prg_kib};
    use crate::cartridge::Mirroring;
    use crate::mapper::Banking;

    #[test]
    fn switches_8000_from_writes_to_c000_and_up() {
        let mut camerica = mapper(&image(71, 256 * 1024, 0, 1));
        camerica.cpu_write(0x8000, 3);
        assert_eq!(
            prg_kib(&camerica, 0x8000),
            0,
            "$8000 is not the bank register"
        );
        camerica.cpu_write(0xC000, 3);
        assert_eq!(prg_kib(&camerica, 0x8000), 48);
        assert_eq!(prg_kib(&camerica, 0xC000), 240);
    }

    #[test]
    fn only_9000_writes_set_a_screen_without_a_submapper() {
        let mut camerica = mapper(&image(71, 128 * 1024, 0, 1));
        camerica.cpu_write(0x8000, 0x10);
        assert_eq!(camerica.logic.mirroring(), Mirroring::Vertical);
        camerica.cpu_write(0x9000, 0x10);
        assert_eq!(camerica.logic.mirroring(), Mirroring::SingleScreenUpper);
        camerica.cpu_write(0x9FFF, 0x00);
        assert_eq!(camerica.logic.mirroring(), Mirroring::SingleScreenLower);
    }

    #[test]
    fn fire_hawk_sets_the_screen_from_all_of_8000_to_9fff() {
        let mut bytes = image(71, 128 * 1024, 0, 0);
        bytes[7] |= 0x08;
        bytes[8] = 0x10;
        let mut fire_hawk = mapper(&bytes);
        fire_hawk.cpu_write(0x8000, 0x10);
        assert_eq!(fire_hawk.logic.mirroring(), Mirroring::SingleScreenUpper);
    }
}
