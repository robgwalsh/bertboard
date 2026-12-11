//! Mapper 78: Irem's Holy Diver and Jaleco's Uchuusen: Cosmo Carrier, two
//! discrete boards that share a register and disagree about one bit.
//!
//! A write to `$8000`–`$FFFF` (`CCCC MPPP`) puts 16 KiB of program ROM at
//! `$8000` (`PPP`; the last 16 KiB is fixed at `$C000`) and 8 KiB of
//! character ROM at `$0000` (`CCCC`). `M` sets mirroring: on Holy Diver
//! horizontal (0) or vertical (1); on Cosmo Carrier which half of nametable
//! RAM fills the screen.
//!
//! NES 2.0 tells them apart by submapper (1 Cosmo Carrier, 3 Holy Diver).
//! iNES 1.0 dumps of Holy Diver often set the four-screen flag as a hint,
//! and those of Cosmo Carrier clear it, so that flag picks the board here,
//! and Cosmo Carrier's wiring is the default, as in Nestopia and FCEUX. The
//! flag never means four-screen RAM on this mapper.
//!
//! Reference: <https://www.nesdev.org/wiki/INES_Mapper_078>

use super::{Banking, MapperError, check_sizes};
use crate::cartridge::Mirroring;
use crate::inspect::MapperRegister;
use serde::{Deserialize, Serialize};

const PRG_BANK_LEN: usize = 16 * 1024;
const CHR_BANK_LEN: usize = 8 * 1024;

/// Which game's board this is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub(super) enum Wiring {
    /// Uchuusen: Cosmo Carrier (submapper 1): one screen.
    CosmoCarrier,
    /// Holy Diver (submapper 3): horizontal or vertical.
    HolyDiver,
}

impl Wiring {
    /// The wiring a cartridge's header asks for.
    pub(super) fn of(submapper: Option<u8>, mirroring: Mirroring) -> Self {
        match submapper {
            Some(3) => Self::HolyDiver,
            Some(1) => Self::CosmoCarrier,
            _ if mirroring == Mirroring::FourScreen => Self::HolyDiver,
            _ => Self::CosmoCarrier,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct Irem78 {
    wiring: Wiring,
    prg_banks: usize,
    chr_banks: usize,
    register: u8,
}

impl Irem78 {
    pub(super) fn new(wiring: Wiring, prg_len: usize, chr_len: usize) -> Result<Self, MapperError> {
        let (prg_banks, chr_banks) =
            check_sizes("Mapper 78", prg_len, PRG_BANK_LEN, chr_len, CHR_BANK_LEN)?;
        Ok(Self {
            wiring,
            prg_banks,
            chr_banks,
            register: 0,
        })
    }

    pub(super) fn wiring(&self) -> Wiring {
        self.wiring
    }
}

impl Banking for Irem78 {
    fn prg_offset(&self, addr: u16) -> usize {
        let bank = if addr < 0xC000 {
            usize::from(self.register & 0b111) % self.prg_banks
        } else {
            self.prg_banks - 1
        };
        bank * PRG_BANK_LEN + usize::from(addr & 0x3FFF)
    }

    fn chr_offset(&self, addr: u16) -> usize {
        usize::from(self.register >> 4) % self.chr_banks * CHR_BANK_LEN + usize::from(addr)
    }

    fn write_register(&mut self, _addr: u16, data: u8) {
        self.register = data;
    }

    fn registers(&self) -> Vec<MapperRegister> {
        vec![MapperRegister::new("Bank select", self.register)]
    }

    fn mirroring(&self) -> Mirroring {
        let m = self.register & 0b1000 != 0;
        match (self.wiring, m) {
            (Wiring::HolyDiver, false) => Mirroring::Horizontal,
            (Wiring::HolyDiver, true) => Mirroring::Vertical,
            (Wiring::CosmoCarrier, false) => Mirroring::SingleScreenLower,
            (Wiring::CosmoCarrier, true) => Mirroring::SingleScreenUpper,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::super::tests::{chr_kib, image, mapper, prg_kib};
    use crate::cartridge::Mirroring;
    use crate::mapper::Banking;

    #[test]
    fn banks_and_mirrors_by_one_register() {
        // iNES 1.0 with the four-screen flag: Holy Diver.
        let mut holy_diver = mapper(&image(78, 128 * 1024, 128 * 1024, 0b1000));
        holy_diver.cpu_write(0x8000, 0b0101_1010);
        assert_eq!(prg_kib(&holy_diver, 0x8000), 32);
        assert_eq!(prg_kib(&holy_diver, 0xC000), 112);
        assert_eq!(chr_kib(&holy_diver, 0x0000), 40);
        assert_eq!(holy_diver.logic.mirroring(), Mirroring::Vertical);
        assert_eq!(
            holy_diver.nametable_index(0x2800),
            0,
            "no four-screen RAM: vertical"
        );

        let mut cosmo_carrier = mapper(&image(78, 128 * 1024, 128 * 1024, 0));
        cosmo_carrier.cpu_write(0x8000, 0b1000);
        assert_eq!(
            cosmo_carrier.logic.mirroring(),
            Mirroring::SingleScreenUpper
        );
    }
}
