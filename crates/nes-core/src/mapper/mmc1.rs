//! MMC1 (mapper 1, the SxROM boards): five registers loaded one bit at a time.
//!
//! Each write to `$8000`–`$FFFF` shifts bit 0 of the value into a 5-bit shift
//! register, low bit first; the fifth write copies it to the register its
//! address picks (`$8000` control, `$A000` CHR bank 0, `$C000` CHR bank 1,
//! `$E000` PRG bank). A write with bit 7 set empties the shift register and
//! fixes the last PRG bank at `$C000`. Writes on consecutive CPU cycles, such
//! as the two a read-modify-write instruction makes, count only once.
//!
//! - Control: bits 0–1 mirroring (one-screen lower, one-screen upper,
//!   vertical, horizontal); bits 2–3 PRG mode (32 KiB; 16 KiB with the first
//!   bank fixed at `$8000`; 16 KiB with the last fixed at `$C000`); bit 4 CHR
//!   mode (one 8 KiB bank, or two 4 KiB banks).
//! - PRG bank: bits 0–3 the 16 KiB bank; bit 4 switches PRG RAM off.
//! - CHR bank 0's upper bits double as more address lines on boards with
//!   8 KiB of CHR RAM: bit 4 picks the 256 KiB half of 512 KiB of PRG ROM
//!   (SUROM), and bits 2–3 the 8 KiB bank of 16 or 32 KiB of PRG RAM
//!   (SOROM, SXROM). On SNROM, bit 4 switches PRG RAM off instead.
//!
//! Reference: <https://www.nesdev.org/wiki/MMC1>

use super::{Banking, MapperError, check_sizes};
use crate::cartridge::Mirroring;
use crate::inspect::MapperRegister;
use serde::{Deserialize, Serialize};

const PRG_BANK_LEN: usize = 16 * 1024;
const CHR_BANK_LEN: usize = 4 * 1024;
const PRG_RAM_BANK_LEN: usize = 8 * 1024;
/// Program ROM a PRG bank number can reach; SUROM doubles it.
const PRG_HALF_LEN: usize = 256 * 1024;
const BANKS_PER_HALF: usize = PRG_HALF_LEN / PRG_BANK_LEN;
/// The control register at power-on: the last PRG bank fixed at `$C000`.
const POWER_ON_CONTROL: u8 = 0b0_1100;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct Mmc1 {
    prg_banks: usize,
    chr_banks: usize,
    /// Which board this is, as far as it matters.
    variant: Variant,
    /// Bits shifted in so far, arriving at bit 4 and moving down.
    shift: u8,
    shifted: u8,
    control: u8,
    chr_bank: [u8; 2],
    prg_bank: u8,
    /// Whether the CPU wrote to the registers in this cycle, and in the last.
    wrote_this_cycle: bool,
    wrote_last_cycle: bool,
}

/// What CHR bank 0's upper bits do.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
enum Variant {
    /// Nothing (CHR ROM boards).
    Plain,
    /// Bit 4 switches PRG RAM off.
    Snrom,
    /// Bit 4 picks the PRG half, bits 2-3 the PRG RAM bank.
    Extended,
}

impl Mmc1 {
    pub(super) fn new(
        prg_len: usize,
        chr_len: usize,
        chr_is_ram: bool,
        prg_ram_len: usize,
    ) -> Result<Self, MapperError> {
        let (prg_banks, chr_banks) =
            check_sizes("MMC1", prg_len, PRG_BANK_LEN, chr_len, CHR_BANK_LEN)?;
        if prg_len > 2 * PRG_HALF_LEN {
            return Err(MapperError::PrgRomSize {
                board: "MMC1",
                len: prg_len,
            });
        }
        let variant = if !chr_is_ram || chr_len != 2 * CHR_BANK_LEN {
            Variant::Plain
        } else if prg_len <= PRG_HALF_LEN && prg_ram_len == PRG_RAM_BANK_LEN {
            Variant::Snrom
        } else {
            Variant::Extended
        };
        Ok(Self {
            prg_banks,
            chr_banks,
            variant,
            shift: 0,
            shifted: 0,
            control: POWER_ON_CONTROL,
            chr_bank: [0; 2],
            prg_bank: 0,
            wrote_this_cycle: false,
            wrote_last_cycle: false,
        })
    }

    /// The 4 KiB CHR bank at PPU `$0000` (`half` 0) or `$1000` (`half` 1).
    fn chr_bank(&self, half: u8) -> u8 {
        if self.control & 0b1_0000 == 0 {
            (self.chr_bank[0] & !1) | half
        } else {
            self.chr_bank[usize::from(half)]
        }
    }
}

impl Banking for Mmc1 {
    fn prg_offset(&self, addr: u16) -> usize {
        let bank = usize::from(self.prg_bank & 0x0F);
        let high_window = addr >= 0xC000;
        let in_half = match (self.control >> 2) & 0b11 {
            0 | 1 => (bank & !1) | usize::from(high_window),
            2 if high_window => bank,
            2 => 0,
            _ if high_window => BANKS_PER_HALF - 1,
            _ => bank,
        };
        let half = if self.variant == Variant::Extended && self.chr_bank[0] & 0b1_0000 != 0 {
            BANKS_PER_HALF
        } else {
            0
        };
        (half + in_half) % self.prg_banks * PRG_BANK_LEN + usize::from(addr & 0x3FFF)
    }

    fn chr_offset(&self, addr: u16) -> usize {
        let bank = usize::from(self.chr_bank(u8::from(addr >= 0x1000)));
        bank % self.chr_banks * CHR_BANK_LEN + usize::from(addr & 0x0FFF)
    }

    fn prg_ram_offset(&self, addr: u16) -> Option<usize> {
        let switched_off = self.prg_bank & 0b1_0000 != 0
            || (self.variant == Variant::Snrom && self.chr_bank[0] & 0b1_0000 != 0);
        if switched_off {
            return None;
        }
        let bank = if self.variant == Variant::Extended {
            usize::from((self.chr_bank[0] >> 2) & 0b11)
        } else {
            0
        };
        // Banks past the RAM's end wrap, as it is indexed modulo its size.
        Some(bank * PRG_RAM_BANK_LEN + usize::from(addr - 0x6000))
    }

    fn write_register(&mut self, addr: u16, data: u8) {
        let ignored = self.wrote_last_cycle;
        self.wrote_this_cycle = true;
        if ignored {
            return;
        }
        if data & 0x80 != 0 {
            self.shift = 0;
            self.shifted = 0;
            self.control |= POWER_ON_CONTROL;
            return;
        }
        self.shift = (self.shift >> 1) | ((data & 1) << 4);
        self.shifted += 1;
        if self.shifted < 5 {
            return;
        }
        let value = self.shift;
        match (addr >> 13) & 0b11 {
            0 => self.control = value,
            1 => self.chr_bank[0] = value,
            2 => self.chr_bank[1] = value,
            _ => self.prg_bank = value,
        }
        self.shift = 0;
        self.shifted = 0;
    }

    fn registers(&self) -> Vec<MapperRegister> {
        vec![
            MapperRegister::new("Shift register", self.shift),
            MapperRegister::new("Shift writes", self.shifted),
            MapperRegister::new("Control", self.control),
            MapperRegister::new("CHR bank 0", self.chr_bank[0]),
            MapperRegister::new("CHR bank 1", self.chr_bank[1]),
            MapperRegister::new("PRG bank", self.prg_bank),
        ]
    }

    fn mirroring(&self) -> Mirroring {
        match self.control & 0b11 {
            0 => Mirroring::SingleScreenLower,
            1 => Mirroring::SingleScreenUpper,
            2 => Mirroring::Vertical,
            _ => Mirroring::Horizontal,
        }
    }

    fn cpu_cycle(&mut self) {
        self.wrote_last_cycle = self.wrote_this_cycle;
        self.wrote_this_cycle = false;
    }
}

#[cfg(test)]
mod tests {
    use super::super::Mapper;
    use super::super::tests::{chr_kib, image, mapper, prg_kib};

    /// Loads an MMC1 register the way games do: five writes, a cycle apart.
    fn load(mapper: &mut Mapper, addr: u16, value: u8) {
        for bit in 0..5 {
            mapper.cpu_write(addr, (value >> bit) & 1);
            mapper.cpu_cycle();
            mapper.cpu_cycle();
        }
    }

    #[test]
    fn powers_on_with_the_last_bank_at_c000() {
        let mmc1 = mapper(&image(1, 128 * 1024, 32 * 1024, 0));
        assert_eq!(prg_kib(&mmc1, 0x8000), 0);
        assert_eq!(prg_kib(&mmc1, 0xC000), 112);
    }

    #[test]
    fn switches_program_rom_in_each_mode() {
        let mut mmc1 = mapper(&image(1, 128 * 1024, 32 * 1024, 0));
        load(&mut mmc1, 0xE000, 5);
        assert_eq!((prg_kib(&mmc1, 0x8000), prg_kib(&mmc1, 0xC000)), (80, 112));
        load(&mut mmc1, 0x8000, 0b0_1000);
        assert_eq!((prg_kib(&mmc1, 0x8000), prg_kib(&mmc1, 0xC000)), (0, 80));
        load(&mut mmc1, 0x8000, 0b0_0000);
        assert_eq!(
            (prg_kib(&mmc1, 0x8000), prg_kib(&mmc1, 0xC000)),
            (64, 80),
            "32 KiB mode ignores the low bit"
        );
    }

    #[test]
    fn switches_character_memory_in_8_and_4_kib() {
        let mut mmc1 = mapper(&image(1, 128 * 1024, 32 * 1024, 0));
        load(&mut mmc1, 0xA000, 5);
        load(&mut mmc1, 0xC000, 2);
        assert_eq!((chr_kib(&mmc1, 0x0000), chr_kib(&mmc1, 0x1000)), (16, 20));
        load(&mut mmc1, 0x8000, 0b1_1100);
        assert_eq!((chr_kib(&mmc1, 0x0000), chr_kib(&mmc1, 0x1000)), (20, 8));
    }

    #[test]
    fn sets_mirroring() {
        let mut mmc1 = mapper(&image(1, 128 * 1024, 32 * 1024, 0));
        // Which half of nametable RAM the second and third nametables use:
        // one-screen lower, one-screen upper, vertical, horizontal.
        for (value, halves) in [(0, [0, 0]), (1, [1, 1]), (2, [1, 0]), (3, [0, 1])] {
            load(&mut mmc1, 0x8000, 0b0_1100 | value);
            let half = |addr| mmc1.nametable_index(addr) / 0x400;
            assert_eq!([half(0x2400), half(0x2800)], halves, "control {value}");
        }
    }

    #[test]
    fn ignores_the_second_of_two_writes_on_consecutive_cycles() {
        let mut mmc1 = mapper(&image(1, 128 * 1024, 32 * 1024, 0));
        // INC $E000 writes the old value, then the new one, a cycle apart.
        for bit in [1, 0, 0, 0, 0] {
            mmc1.cpu_write(0xE000, bit);
            mmc1.cpu_cycle();
            mmc1.cpu_write(0xE000, 1);
            mmc1.cpu_cycle();
            mmc1.cpu_cycle();
        }
        assert_eq!(prg_kib(&mmc1, 0x8000), 16);
    }

    #[test]
    fn a_write_with_bit_7_resets_the_shift_register() {
        let mut mmc1 = mapper(&image(1, 128 * 1024, 32 * 1024, 0));
        load(&mut mmc1, 0x8000, 0b0_0000);
        mmc1.cpu_write(0xE000, 1);
        mmc1.cpu_cycle();
        mmc1.cpu_cycle();
        mmc1.cpu_write(0x8000, 0x80);
        mmc1.cpu_cycle();
        mmc1.cpu_cycle();
        load(&mut mmc1, 0xE000, 2);
        assert_eq!((prg_kib(&mmc1, 0x8000), prg_kib(&mmc1, 0xC000)), (32, 112));
    }

    #[test]
    fn surom_picks_the_program_half_and_sxrom_the_ram_bank() {
        let mut bytes = image(1, 512 * 1024, 0, 0);
        bytes[7] |= 0x08;
        bytes[10] = 0x09;
        bytes[11] = 0x07;
        let mut surom = mapper(&bytes);
        assert_eq!(
            prg_kib(&surom, 0xC000),
            240,
            "the last bank of the first half"
        );
        load(&mut surom, 0xA000, 0b1_1000);
        assert_eq!(prg_kib(&surom, 0xC000), 496);
        surom.cpu_write(0x6000, 0x5A);
        load(&mut surom, 0xA000, 0b1_0000);
        assert_eq!(surom.cpu_read(0x6000), Some(0), "another RAM bank");
        load(&mut surom, 0xA000, 0b1_1000);
        assert_eq!(surom.cpu_read(0x6000), Some(0x5A));
        load(&mut surom, 0xE000, 0b1_0000);
        assert_eq!(
            surom.cpu_read(0x6000),
            None,
            "PRG bank bit 4 switches RAM off"
        );
    }
}
