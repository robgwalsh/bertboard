//! Boards with one latch that picks both a 32 KiB window of program ROM and
//! an 8 KiB window of character ROM. They differ in which bits mean what,
//! and where the latch answers:
//!
//! | Mapper | Board        | Latch at                       | Bits      | PRG   | CHR   |
//! |--------|--------------|--------------------------------|-----------|-------|-------|
//! | 11     | Color Dreams | `$8000`–`$FFFF`                | `CCCC LLPP` | 0–1 | 4–7   |
//! | 66     | GxROM        | `$8000`–`$FFFF`                | `xxPP xxCC` | 4–5 | 0–1   |
//! | 79     | NINA-03/06   | `$4100`–`$5FFF` with A8 set    | `.... PCCC` | 3   | 0–2   |
//!
//! Color Dreams' `LL` bits drove its lockout-defeat circuit and change
//! nothing in the memory map. Mirroring is soldered on all three.
//!
//! References:
//! - <https://www.nesdev.org/wiki/Color_Dreams>
//! - <https://www.nesdev.org/wiki/GxROM>
//! - <https://www.nesdev.org/wiki/NINA-003-006>

use super::{Banking, MapperError, check_sizes};
use crate::cartridge::Mirroring;
use crate::inspect::MapperRegister;
use serde::{Deserialize, Serialize};

const PRG_BANK_LEN: usize = 32 * 1024;
const CHR_BANK_LEN: usize = 8 * 1024;

/// Which board this is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub(super) enum Layout {
    ColorDreams,
    Gxrom,
    Nina03,
}

impl Layout {
    fn name(self) -> &'static str {
        match self {
            Self::ColorDreams => "Color Dreams",
            Self::Gxrom => "GxROM",
            Self::Nina03 => "NINA-03/06",
        }
    }

    /// The 32 KiB program bank and 8 KiB character bank `latch` selects.
    fn banks(self, latch: u8) -> (u8, u8) {
        match self {
            Self::ColorDreams => (latch & 0b11, latch >> 4),
            Self::Gxrom => ((latch >> 4) & 0b11, latch & 0b11),
            Self::Nina03 => ((latch >> 3) & 1, latch & 0b111),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct PrgChrLatch {
    layout: Layout,
    prg_banks: usize,
    chr_banks: usize,
    latch: u8,
    mirroring: Mirroring,
}

impl PrgChrLatch {
    pub(super) fn new(
        layout: Layout,
        prg_len: usize,
        chr_len: usize,
        mirroring: Mirroring,
    ) -> Result<Self, MapperError> {
        let (prg_banks, chr_banks) =
            check_sizes(layout.name(), prg_len, PRG_BANK_LEN, chr_len, CHR_BANK_LEN)?;
        Ok(Self {
            layout,
            prg_banks,
            chr_banks,
            latch: 0,
            mirroring,
        })
    }

    pub(super) fn layout(&self) -> Layout {
        self.layout
    }
}

impl Banking for PrgChrLatch {
    fn prg_offset(&self, addr: u16) -> usize {
        let (bank, _) = self.layout.banks(self.latch);
        usize::from(bank) % self.prg_banks * PRG_BANK_LEN + usize::from(addr & 0x7FFF)
    }

    fn chr_offset(&self, addr: u16) -> usize {
        let (_, bank) = self.layout.banks(self.latch);
        usize::from(bank) % self.chr_banks * CHR_BANK_LEN + usize::from(addr & 0x1FFF)
    }

    fn write_register(&mut self, _addr: u16, data: u8) {
        if self.layout != Layout::Nina03 {
            self.latch = data;
        }
    }

    fn low_write(&mut self, addr: u16, data: u8) {
        // NINA-03/06 decodes 010x xxx1 xxxx xxxx.
        if self.layout == Layout::Nina03 && addr & 0xE100 == 0x4100 {
            self.latch = data;
        }
    }

    fn registers(&self) -> Vec<MapperRegister> {
        vec![MapperRegister::new("Bank select", self.latch)]
    }

    fn mirroring(&self) -> Mirroring {
        self.mirroring
    }
}

#[cfg(test)]
mod tests {
    use super::super::tests::{chr_kib, image, mapper, prg_kib};

    #[test]
    fn gxrom_takes_program_from_bits_4_5_and_characters_from_bits_0_1() {
        let mut gxrom = mapper(&image(66, 128 * 1024, 32 * 1024, 0));
        assert_eq!((prg_kib(&gxrom, 0x8000), chr_kib(&gxrom, 0)), (0, 0));
        gxrom.cpu_write(0x8000, 0b0010_0011);
        assert_eq!(prg_kib(&gxrom, 0x8000), 64);
        assert_eq!(prg_kib(&gxrom, 0xFFFF), 95);
        assert_eq!(chr_kib(&gxrom, 0x1FFF), 31);
    }

    #[test]
    fn color_dreams_takes_program_from_bits_0_1_and_characters_from_4_7() {
        let mut dreams = mapper(&image(11, 128 * 1024, 128 * 1024, 0));
        dreams.cpu_write(0xFFFF, 0b1010_0101);
        assert_eq!(
            prg_kib(&dreams, 0x8000),
            32,
            "bit 2 drove the lockout defeat"
        );
        assert_eq!(chr_kib(&dreams, 0x0000), 80);
    }

    #[test]
    fn nina_03_answers_only_where_a8_is_set_below_6000() {
        let mut nina = mapper(&image(79, 64 * 1024, 64 * 1024, 0));
        nina.cpu_write(0x8000, 0x0F);
        nina.cpu_write(0x4020, 0x0F);
        nina.cpu_write(0x4200, 0x0F);
        assert_eq!((prg_kib(&nina, 0x8000), chr_kib(&nina, 0)), (0, 0));
        nina.cpu_write(0x5F00, 0b1101);
        assert_eq!((prg_kib(&nina, 0x8000), chr_kib(&nina, 0)), (32, 40));
        nina.cpu_write(0x4100, 0b0010);
        assert_eq!((prg_kib(&nina, 0x8000), chr_kib(&nina, 0)), (0, 16));
    }
}
