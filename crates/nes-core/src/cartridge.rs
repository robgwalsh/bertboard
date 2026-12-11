//! Cartridge images in the iNES file format, and its NES 2.0 extension.
//!
//! NES 2.0 headers add the mapper number's upper bits and the sizes of the
//! cartridge's RAM. Old iNES dumps often have junk, such as `DiskDude!`, in
//! bytes 7–15; when bytes 12–15 are not zero, the mapper number's upper
//! nibble is junk too and is ignored, as NESdev recommends.
//!
//! References:
//! - <https://www.nesdev.org/wiki/INES>
//! - <https://www.nesdev.org/wiki/NES_2.0>

use serde::{Deserialize, Serialize};
use thiserror::Error;

const HEADER_LEN: usize = 16;
const TRAINER_LEN: usize = 512;
const PRG_BANK_LEN: usize = 16 * 1024;
const CHR_BANK_LEN: usize = 8 * 1024;
const MAGIC: &[u8; 4] = b"NES\x1A";

/// How the cartridge wires the PPU's two physical nametables.
///
/// Reference: <https://www.nesdev.org/wiki/Mirroring#Nametable_Mirroring>
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum Mirroring {
    /// Nametables stacked vertically, mirrored horizontally (vertical scrolling games).
    Horizontal,
    /// Nametables side by side, mirrored vertically (horizontal scrolling games).
    Vertical,
    /// The cartridge supplies extra VRAM for four independent nametables.
    FourScreen,
    /// All four nametables are the first half of nametable RAM. Only a
    /// mapper sets this, at run time; a header cannot.
    SingleScreenLower,
    /// All four nametables are the second half of nametable RAM. Only a
    /// mapper sets this, at run time; a header cannot.
    SingleScreenUpper,
}

impl Mirroring {
    /// Which kilobyte of nametable memory `quadrant` (0–3, for `$2000`,
    /// `$2400`, `$2800` and `$2C00`) shows with this wiring.
    #[must_use]
    pub fn page(self, quadrant: u8) -> NametablePage {
        use NametablePage::{CartA, CartB, CiramA, CiramB};
        let pages = match self {
            Self::Horizontal => [CiramA, CiramA, CiramB, CiramB],
            Self::Vertical => [CiramA, CiramB, CiramA, CiramB],
            Self::FourScreen => [CiramA, CiramB, CartA, CartB],
            Self::SingleScreenLower => [CiramA; 4],
            Self::SingleScreenUpper => [CiramB; 4],
        };
        pages[usize::from(quadrant & 0b11)]
    }
}

/// A kilobyte of nametable memory: one of the console's two (CIRAM, the
/// 2 KiB of nametable RAM inside the NES), or one of the two that a
/// four-screen cartridge carries.
///
/// Reference: <https://www.nesdev.org/wiki/Mirroring>
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum NametablePage {
    /// The console's first kilobyte (CIRAM A10 low).
    CiramA,
    /// The console's second kilobyte (CIRAM A10 high).
    CiramB,
    /// The cartridge's first kilobyte.
    CartA,
    /// The cartridge's second kilobyte.
    CartB,
}

impl NametablePage {
    /// Where the page starts in nametable memory taken as one 4 KiB space:
    /// the console's 2 KiB, then the cartridge's.
    #[must_use]
    pub fn offset(self) -> usize {
        match self {
            Self::CiramA => 0x000,
            Self::CiramB => 0x400,
            Self::CartA => 0x800,
            Self::CartB => 0xC00,
        }
    }
}

/// Why a byte slice is not a usable iNES image.
#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum RomError {
    /// The data is shorter than the 16-byte header.
    #[error("file is {len} bytes, too short for a 16-byte iNES header")]
    TooShort {
        /// Length of the data that was provided.
        len: usize,
    },
    /// The data does not start with `NES` followed by `$1A`.
    #[error("missing iNES magic number (expected \"NES\\x1A\")")]
    BadMagic,
    /// The header gives a ROM size in NES 2.0's exponent-multiplier form,
    /// used only for sizes that are not a multiple of the bank size.
    #[error("the header gives a ROM size in NES 2.0's exponent form, which is not supported")]
    ExponentSize,
    /// The header declares more PRG or CHR data than the file contains.
    #[error("header declares {expected} bytes of ROM data but the file holds {actual}")]
    Truncated {
        /// Bytes of trainer, PRG and CHR data the header promises.
        expected: usize,
        /// Bytes actually present after the header.
        actual: usize,
    },
}

/// The contents of a cartridge: program ROM, character ROM and how they are wired.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Cartridge {
    prg_rom: Vec<u8>,
    chr_rom: Vec<u8>,
    mapper: u16,
    submapper: Option<u8>,
    mirroring: Mirroring,
    prg_ram_len: Option<usize>,
    chr_ram_len: Option<usize>,
    battery: bool,
}

impl Cartridge {
    /// A cartridge built from its parts rather than parsed from a file:
    /// program ROM, character ROM (empty for a board with CHR RAM), the iNES
    /// mapper number and the nametable wiring.
    #[must_use]
    pub fn new(prg_rom: Vec<u8>, chr_rom: Vec<u8>, mapper: u16, mirroring: Mirroring) -> Self {
        Self {
            prg_rom,
            chr_rom,
            mapper,
            submapper: None,
            mirroring,
            prg_ram_len: None,
            chr_ram_len: None,
            battery: false,
        }
    }

    /// Parses an iNES image.
    ///
    /// NES 2.0 images parse too, but only their iNES-compatible fields are read.
    ///
    /// # Errors
    ///
    /// Returns a [`RomError`] if the header is missing or malformed, or if the
    /// file holds less ROM data than the header declares.
    pub fn from_ines(bytes: &[u8]) -> Result<Self, RomError> {
        let (header, body) = bytes
            .split_first_chunk::<HEADER_LEN>()
            .ok_or(RomError::TooShort { len: bytes.len() })?;
        if !header.starts_with(MAGIC) {
            return Err(RomError::BadMagic);
        }

        let [
            _,
            _,
            _,
            _,
            prg_low,
            chr_low,
            flags6,
            flags7,
            mapper_high,
            rom_size_high,
            prg_ram_shifts,
            chr_ram_shifts,
            ref padding @ ..,
        ] = *header;
        let low_mapper = u16::from(flags6 >> 4);
        let (mapper, submapper, prg_banks, chr_banks, prg_ram_len, chr_ram_len) =
            if flags7 & 0b0000_1100 == 0b0000_1000 {
                (
                    low_mapper | u16::from(flags7 & 0xF0) | (u16::from(mapper_high & 0x0F) << 8),
                    Some(mapper_high >> 4),
                    rom_banks(prg_low, rom_size_high & 0x0F)?,
                    rom_banks(chr_low, rom_size_high >> 4)?,
                    Some(ram_len(prg_ram_shifts & 0x0F) + ram_len(prg_ram_shifts >> 4)),
                    Some(ram_len(chr_ram_shifts & 0x0F) + ram_len(chr_ram_shifts >> 4)),
                )
            } else {
                let high = if padding.iter().all(|&byte| byte == 0) {
                    u16::from(flags7 & 0xF0)
                } else {
                    0
                };
                (
                    low_mapper | high,
                    None,
                    usize::from(prg_low),
                    usize::from(chr_low),
                    None,
                    None,
                )
            };
        let trainer_len = if flags6 & 0b0000_0100 == 0 {
            0
        } else {
            TRAINER_LEN
        };
        let prg_len = prg_banks * PRG_BANK_LEN;
        let chr_len = chr_banks * CHR_BANK_LEN;

        let expected = trainer_len + prg_len + chr_len;
        if body.len() < expected {
            return Err(RomError::Truncated {
                expected,
                actual: body.len(),
            });
        }
        let (prg_rom, rest) = body[trainer_len..].split_at(prg_len);
        let chr_rom = &rest[..chr_len];

        let mirroring = if flags6 & 0b0000_1000 != 0 {
            Mirroring::FourScreen
        } else if flags6 & 0b0000_0001 != 0 {
            Mirroring::Vertical
        } else {
            Mirroring::Horizontal
        };

        Ok(Self {
            prg_rom: prg_rom.to_vec(),
            chr_rom: chr_rom.to_vec(),
            mapper,
            submapper,
            mirroring,
            prg_ram_len,
            chr_ram_len,
            battery: flags6 & 0b0000_0010 != 0,
        })
    }

    /// Program ROM, the code and data the CPU sees at `$8000`–`$FFFF`.
    #[must_use]
    pub fn prg_rom(&self) -> &[u8] {
        &self.prg_rom
    }

    /// Character ROM, the tile patterns the PPU sees at `$0000`–`$1FFF`.
    ///
    /// Empty when the cartridge uses CHR RAM instead.
    #[must_use]
    pub fn chr_rom(&self) -> &[u8] {
        &self.chr_rom
    }

    /// The program and character ROMs, for the board that takes them.
    pub(crate) fn into_roms(self) -> (Vec<u8>, Vec<u8>) {
        (self.prg_rom, self.chr_rom)
    }

    /// The iNES mapper number (0 is NROM, the board used by the book's games).
    #[must_use]
    pub fn mapper(&self) -> u16 {
        self.mapper
    }

    /// The NES 2.0 submapper, which tells apart boards that share a mapper
    /// number. `None` for an iNES 1.0 header, which has none.
    #[must_use]
    pub fn submapper(&self) -> Option<u8> {
        self.submapper
    }

    /// Bytes of RAM at `$6000`, battery-backed or not, when the header says
    /// (NES 2.0). `None` for an iNES 1.0 header, which cannot.
    #[must_use]
    pub fn prg_ram_len(&self) -> Option<usize> {
        self.prg_ram_len
    }

    /// Bytes of character RAM, when the header says (NES 2.0). `None` for an
    /// iNES 1.0 header: then a cartridge without character ROM has 8 KiB.
    #[must_use]
    pub fn chr_ram_len(&self) -> Option<usize> {
        self.chr_ram_len
    }

    /// Whether a battery keeps the RAM at `$6000` when the power is off, so
    /// games can save in it.
    #[must_use]
    pub fn has_battery(&self) -> bool {
        self.battery
    }

    /// The hard-wired nametable mirroring.
    #[must_use]
    pub fn mirroring(&self) -> Mirroring {
        self.mirroring
    }
}

/// A ROM size in banks, from NES 2.0's low byte and high nibble.
fn rom_banks(low: u8, high: u8) -> Result<usize, RomError> {
    if high == 0x0F {
        return Err(RomError::ExponentSize);
    }
    Ok(usize::from(u16::from_le_bytes([low, high])))
}

/// A RAM size from an NES 2.0 shift count: none, or 64 bytes shifted left.
fn ram_len(shift: u8) -> usize {
    if shift == 0 { 0 } else { 64 << shift }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn image(prg_banks: u8, chr_banks: u8, flags6: u8, flags7: u8) -> Vec<u8> {
        let mut bytes = vec![
            b'N', b'E', b'S', 0x1A, prg_banks, chr_banks, flags6, flags7, 0, 0, 0, 0, 0, 0, 0, 0,
        ];
        if flags6 & 0b0000_0100 != 0 {
            bytes.extend(std::iter::repeat_n(0xEE, TRAINER_LEN));
        }
        bytes.extend(std::iter::repeat_n(
            0xAA,
            usize::from(prg_banks) * PRG_BANK_LEN,
        ));
        bytes.extend(std::iter::repeat_n(
            0xCC,
            usize::from(chr_banks) * CHR_BANK_LEN,
        ));
        bytes
    }

    #[test]
    fn parses_nrom_128() {
        let cart = Cartridge::from_ines(&image(1, 1, 0b0000_0001, 0)).unwrap();
        assert_eq!(cart.prg_rom().len(), PRG_BANK_LEN);
        assert_eq!(cart.chr_rom().len(), CHR_BANK_LEN);
        assert!(cart.prg_rom().iter().all(|&b| b == 0xAA));
        assert!(cart.chr_rom().iter().all(|&b| b == 0xCC));
        assert_eq!(cart.mapper(), 0);
        assert_eq!(cart.mirroring(), Mirroring::Vertical);
    }

    #[test]
    fn skips_trainer() {
        let cart = Cartridge::from_ines(&image(1, 0, 0b0000_0100, 0)).unwrap();
        assert!(cart.prg_rom().iter().all(|&b| b == 0xAA));
        assert_eq!(cart.chr_rom(), []);
    }

    #[test]
    fn combines_mapper_nibbles() {
        let cart = Cartridge::from_ines(&image(1, 1, 0x40, 0x10)).unwrap();
        assert_eq!(cart.mapper(), 0x14);
    }

    #[test]
    fn decodes_mirroring() {
        let mirroring = |flags6| {
            Cartridge::from_ines(&image(1, 1, flags6, 0))
                .unwrap()
                .mirroring()
        };
        assert_eq!(mirroring(0b0000_0000), Mirroring::Horizontal);
        assert_eq!(mirroring(0b0000_0001), Mirroring::Vertical);
        assert_eq!(mirroring(0b0000_1001), Mirroring::FourScreen);
    }

    #[test]
    fn mirroring_names_each_quadrants_page() {
        use NametablePage::{CartA, CartB, CiramA, CiramB};
        let pages = |mirroring: Mirroring| [0, 1, 2, 3].map(|quadrant| mirroring.page(quadrant));
        assert_eq!(
            pages(Mirroring::Horizontal),
            [CiramA, CiramA, CiramB, CiramB]
        );
        assert_eq!(pages(Mirroring::Vertical), [CiramA, CiramB, CiramA, CiramB]);
        assert_eq!(pages(Mirroring::FourScreen), [CiramA, CiramB, CartA, CartB]);
        assert_eq!(pages(Mirroring::SingleScreenUpper), [CiramB; 4]);
    }

    #[test]
    fn reads_nes_2_0_mapper_bits_and_ram_sizes() {
        let mut bytes = image(2, 0, 0x10, 0x48);
        // Mapper bits 8-11, then 8 KiB of battery-backed PRG RAM, 2 KiB of
        // volatile PRG RAM and 32 KiB of CHR RAM.
        bytes[8] = 0x31;
        bytes[10] = 0x75;
        bytes[11] = 0x09;
        let cart = Cartridge::from_ines(&bytes).unwrap();
        assert_eq!(cart.mapper(), 0x141);
        assert_eq!(cart.submapper(), Some(3));
        assert_eq!(cart.prg_rom().len(), 2 * PRG_BANK_LEN);
        assert_eq!(cart.prg_ram_len(), Some(8 * 1024 + 2 * 1024));
        assert_eq!(cart.chr_ram_len(), Some(32 * 1024));

        bytes[9] = 0x0F;
        assert_eq!(Cartridge::from_ines(&bytes), Err(RomError::ExponentSize));
    }

    #[test]
    fn reads_the_battery_flag() {
        assert!(
            !Cartridge::from_ines(&image(1, 1, 0, 0))
                .unwrap()
                .has_battery()
        );
        assert!(
            Cartridge::from_ines(&image(1, 1, 0b0000_0010, 0))
                .unwrap()
                .has_battery()
        );
    }

    #[test]
    fn ignores_the_upper_mapper_nibble_of_dirty_ines_headers() {
        let mut bytes = image(1, 1, 0x40, 0x44);
        bytes[7..16].copy_from_slice(b"DiskDude!");
        let cart = Cartridge::from_ines(&bytes).unwrap();
        assert_eq!(cart.mapper(), 4);
        assert_eq!(cart.submapper(), None);
        assert_eq!((cart.prg_ram_len(), cart.chr_ram_len()), (None, None));
    }

    #[test]
    fn rejects_short_data() {
        assert_eq!(
            Cartridge::from_ines(b"NES\x1A"),
            Err(RomError::TooShort { len: 4 })
        );
    }

    #[test]
    fn rejects_bad_magic() {
        let mut bytes = image(1, 1, 0, 0);
        bytes[3] = 0;
        assert_eq!(Cartridge::from_ines(&bytes), Err(RomError::BadMagic));
    }

    #[test]
    fn rejects_truncated_rom() {
        let mut bytes = image(2, 1, 0, 0);
        bytes.truncate(bytes.len() - 1);
        assert_eq!(
            Cartridge::from_ines(&bytes),
            Err(RomError::Truncated {
                expected: 2 * PRG_BANK_LEN + CHR_BANK_LEN,
                actual: 2 * PRG_BANK_LEN + CHR_BANK_LEN - 1,
            })
        );
    }
}
