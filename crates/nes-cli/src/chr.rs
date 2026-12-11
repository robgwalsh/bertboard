//! Converting indexed PNG art into NES tiles (CHR) and nametable maps.
//!
//! A tile is 8×8 pixels, each a colour number from 0 to 3, stored as two
//! 8-byte bit planes: first bit 0 of every row, then bit 1. A row's leftmost
//! pixel is its byte's most significant bit.
//!
//! The PNG must be indexed, so its pixels already are colour numbers: palette
//! entries 0 to 3 stand for colours 0 to 3, whatever RGB the palette gives
//! them, and any other entry is an error.
//!
//! Reference: <https://www.nesdev.org/wiki/PPU_pattern_tables>

use std::io::Cursor;

use anyhow::{Context, Result, bail, ensure};

/// Pixels along each side of a tile.
const TILE_SIDE: usize = 8;
/// The highest colour number a tile can hold.
const MAX_COLOUR: u8 = 3;
/// How many tiles one pattern table holds, and so how many a map can name.
const TABLE_TILES: usize = 256;

/// One tile as the PPU reads it: bit plane 0, then bit plane 1.
pub(crate) type Tile = [u8; 16];

/// An image whose pixels are colour numbers, row by row.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Image {
    width: usize,
    height: usize,
    pixels: Vec<u8>,
}

impl Image {
    /// An image of `width` × `height` colour numbers, both a whole number of
    /// tiles.
    ///
    /// # Errors
    ///
    /// Returns an error if a side is not a multiple of 8, if `pixels` does
    /// not hold exactly one number per pixel, or if a number is above 3.
    pub(crate) fn new(width: usize, height: usize, pixels: Vec<u8>) -> Result<Self> {
        ensure!(
            width.is_multiple_of(TILE_SIDE)
                && height.is_multiple_of(TILE_SIDE)
                && width > 0
                && height > 0,
            "the image is {width}x{height}; both sides must be whole tiles (multiples of 8)"
        );
        ensure!(
            pixels.len() == width * height,
            "expected {} pixels, found {}",
            width * height,
            pixels.len()
        );
        if let Some(index) = pixels.iter().position(|&colour| colour > MAX_COLOUR) {
            bail!(
                "pixel ({}, {}) uses palette entry {}; tiles have colours 0 to 3 only",
                index % width,
                index / width,
                pixels[index]
            );
        }
        Ok(Self {
            width,
            height,
            pixels,
        })
    }

    /// Decodes an indexed PNG of any bit depth.
    ///
    /// # Errors
    ///
    /// Returns an error if the PNG cannot be decoded, is not indexed, or
    /// breaks a rule of [`Image::new`].
    pub(crate) fn from_png(bytes: &[u8]) -> Result<Self> {
        let mut decoder = png::Decoder::new(Cursor::new(bytes));
        decoder.set_transformations(png::Transformations::IDENTITY);
        let mut reader = decoder.read_info()?;
        let mut buffer = vec![0; reader.output_buffer_size().context("image too large")?];
        let info = reader.next_frame(&mut buffer)?;
        ensure!(
            info.color_type == png::ColorType::Indexed,
            "the image is {:?}; save it with an indexed (palette) colour mode",
            info.color_type
        );
        let (width, height) = (usize::try_from(info.width)?, usize::try_from(info.height)?);
        let bits = match info.bit_depth {
            png::BitDepth::One => 1,
            png::BitDepth::Two => 2,
            png::BitDepth::Four => 4,
            png::BitDepth::Eight => 8,
            png::BitDepth::Sixteen => bail!("indexed images cannot have 16-bit pixels"),
        };
        let pixels = buffer[..info.buffer_size()]
            .chunks_exact(info.line_size)
            .flat_map(|line| unpack(line, bits).take(width))
            .collect();
        Self::new(width, height, pixels)
    }

    /// The image cut into tiles, left to right, then top to bottom.
    pub(crate) fn tiles(&self) -> Vec<Tile> {
        let columns = self.width / TILE_SIDE;
        let rows = self.height / TILE_SIDE;
        (0..rows)
            .flat_map(|row| (0..columns).map(move |column| (row, column)))
            .map(|(row, column)| {
                let mut tile = [0; 16];
                for y in 0..TILE_SIDE {
                    let start = (row * TILE_SIDE + y) * self.width + column * TILE_SIDE;
                    let line = &self.pixels[start..start + TILE_SIDE];
                    let (low, high) = line.iter().fold((0u8, 0u8), |(low, high), &colour| {
                        ((low << 1) | (colour & 1), (high << 1) | (colour >> 1))
                    });
                    tile[y] = low;
                    tile[y + TILE_SIDE] = high;
                }
                tile
            })
            .collect()
    }

    /// The image's width in tiles.
    pub(crate) fn columns(&self) -> usize {
        self.width / TILE_SIDE
    }

    /// The image's height in tiles.
    pub(crate) fn rows(&self) -> usize {
        self.height / TILE_SIDE
    }
}

/// Splits a packed row of `bits`-bit pixels into one byte per pixel, the
/// leftmost pixel first (most significant bits).
fn unpack(line: &[u8], bits: u8) -> impl Iterator<Item = u8> + '_ {
    let per_byte = 8 / bits;
    let mask = u8::MAX >> (8 - bits);
    line.iter().flat_map(move |&byte| {
        (0..per_byte).map(move |slot| (byte >> (8 - bits * (slot + 1))) & mask)
    })
}

/// A picture made of tiles: each distinct tile once, and which one fills
/// each cell.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Mapped {
    /// The distinct tiles, in order of first use.
    pub(crate) tiles: Vec<Tile>,
    /// The map: its width and height in tiles, then one tile number per
    /// cell, row by row, each offset by the `base` it was made with.
    pub(crate) map: Vec<u8>,
}

/// Keeps one copy of each distinct tile of `image` and maps every cell to
/// its copy, numbering the copies from `base`.
///
/// # Errors
///
/// Returns an error if the distinct tiles do not fit in the pattern table
/// from `base` on, or the image is wider or taller than 255 tiles.
pub(crate) fn map(image: &Image, base: u8) -> Result<Mapped> {
    let mut tiles: Vec<Tile> = Vec::new();
    let mut map = vec![
        u8::try_from(image.columns()).context("the image is over 255 tiles wide")?,
        u8::try_from(image.rows()).context("the image is over 255 tiles tall")?,
    ];
    for tile in image.tiles() {
        let index = tiles
            .iter()
            .position(|kept| *kept == tile)
            .unwrap_or_else(|| {
                tiles.push(tile);
                tiles.len() - 1
            });
        let available = TABLE_TILES - usize::from(base);
        ensure!(
            tiles.len() <= available,
            "the picture needs more than the {available} tiles from {base} to 255"
        );
        map.push(base + u8::try_from(index)?);
    }
    Ok(Mapped { tiles, map })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// An 8×8 image whose rows are given as strings of colour digits.
    fn image(rows: &[&str]) -> Image {
        let width = rows[0].len();
        let pixels = rows
            .iter()
            .flat_map(|row| row.bytes().map(|digit| digit - b'0'))
            .collect();
        Image::new(width, rows.len(), pixels).unwrap()
    }

    const STRIPES: [&str; 8] = [
        "01230123", "00000000", "11111111", "22222222", "33333333", "00000000", "00000000",
        "30000000",
    ];

    #[test]
    fn tiles_hold_bit_plane_0_then_bit_plane_1() {
        let tiles = image(&STRIPES).tiles();
        assert_eq!(
            tiles,
            [[
                0b0101_0101,
                0,
                0xFF,
                0,
                0xFF,
                0,
                0,
                0b1000_0000, // plane 0
                0b0011_0011,
                0,
                0,
                0xFF,
                0xFF,
                0,
                0,
                0b1000_0000, // plane 1
            ]]
        );
    }

    #[test]
    fn tiles_run_left_to_right_then_down() {
        let mut pixels = vec![0; 16 * 16];
        pixels[8] = 1; // tile 1, top left
        pixels[16 * 8] = 2; // tile 2, top left
        let tiles = Image::new(16, 16, pixels).unwrap().tiles();
        assert_eq!(tiles.len(), 4);
        assert_eq!(tiles[1][0], 0x80);
        assert_eq!(tiles[2][8], 0x80);
        assert_eq!((tiles[0], tiles[3]), ([0; 16], [0; 16]));
    }

    #[test]
    fn rejects_partial_tiles_and_colours_above_3() {
        assert!(Image::new(12, 8, vec![0; 96]).is_err());
        assert!(Image::new(8, 8, vec![0; 63]).is_err());
        let mut pixels = vec![0; 64];
        pixels[9] = 4;
        let err = Image::new(8, 8, pixels).unwrap_err().to_string();
        assert!(err.contains("(1, 1)"), "{err}");
    }

    #[test]
    fn unpacks_every_bit_depth() {
        assert_eq!(
            unpack(&[0b1010_0000], 1).collect::<Vec<_>>(),
            [1, 0, 1, 0, 0, 0, 0, 0]
        );
        assert_eq!(unpack(&[0b1110_0100], 2).collect::<Vec<_>>(), [3, 2, 1, 0]);
        assert_eq!(unpack(&[0x3A], 4).collect::<Vec<_>>(), [3, 10]);
        assert_eq!(unpack(&[7], 8).collect::<Vec<_>>(), [7]);
    }

    #[test]
    fn reads_an_indexed_png() {
        let mut bytes = Vec::new();
        let mut encoder = png::Encoder::new(&mut bytes, 8, 8);
        encoder.set_color(png::ColorType::Indexed);
        encoder.set_depth(png::BitDepth::Two);
        encoder.set_palette(vec![0; 12]);
        let mut writer = encoder.write_header().unwrap();
        // Each row: colours 0, 1, 2, 3, 0, 1, 2, 3 packed four to a byte.
        writer.write_image_data(&[0b0001_1011; 16]).unwrap();
        writer.finish().unwrap();
        let read = Image::from_png(bytes.as_slice()).unwrap();
        assert_eq!(read, image(&["01230123"; 8]));
    }

    #[test]
    fn refuses_a_png_that_is_not_indexed() {
        let mut bytes = Vec::new();
        let mut encoder = png::Encoder::new(&mut bytes, 8, 8);
        encoder.set_color(png::ColorType::Grayscale);
        let mut writer = encoder.write_header().unwrap();
        writer.write_image_data(&[0; 64]).unwrap();
        writer.finish().unwrap();
        assert!(Image::from_png(bytes.as_slice()).is_err());
    }

    #[test]
    fn maps_repeated_tiles_to_one_copy() {
        let mut pixels = vec![0; 24 * 8];
        pixels[8] = 1; // only the middle tile differs
        let mapped = map(&Image::new(24, 8, pixels).unwrap(), 0x80).unwrap();
        assert_eq!(mapped.tiles.len(), 2);
        assert_eq!(mapped.map, [3, 1, 0x80, 0x81, 0x80]);
    }

    #[test]
    fn refuses_more_tiles_than_fit_above_the_base() {
        // 3 distinct tiles cannot start at 254.
        let mut pixels = vec![0; 24 * 8];
        pixels[8] = 1;
        pixels[16] = 2;
        let image = Image::new(24, 8, pixels).unwrap();
        assert!(map(&image, 253).is_ok());
        assert!(map(&image, 254).is_err());
    }
}
