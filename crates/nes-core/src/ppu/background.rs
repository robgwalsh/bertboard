//! The background pipeline: tile fetches feeding 16-bit shift registers.
//!
//! Every 8 dots the PPU fetches one tile's nametable byte, attribute bits and
//! two pattern bytes. The fetched tile is loaded into the low half of the
//! shift registers while the high half is still being drawn, so the pipeline
//! runs two tiles ahead of the beam. The fine X scroll picks which bit of the
//! high half is the current pixel.
//!
//! The low bitplane's shift register shifts in 0s, the high one's 1s, and
//! the palette ones the attribute bits last loaded. A reload replaces all eight low bits, so this
//! only shows when switching rendering off and on skips reloads (AccuracyCoin's
//! BG Serial In).
//!
//! Where each tile came from travels with it, so the Pixel Provenance view
//! can ask which tile a pixel was drawn from.
//!
//! Reference: <https://www.nesdev.org/wiki/PPU_rendering>

use serde::{Deserialize, Serialize};

use super::provenance::{TileOrigin, tile_pattern};

/// One background tile's fetches: what was read, and where from.
#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize)]
pub(super) struct TileFetch {
    pub(super) nametable_address: u16,
    /// Nametable byte: the tile number.
    pub(super) tile: u8,
    pub(super) attribute_address: u16,
    pub(super) attribute: u8,
    /// The 2-bit palette number from the attribute byte.
    pub(super) palette: u8,
    /// The address of the low bitplane of the tile's current row.
    pub(super) pattern_address: u16,
}

impl TileFetch {
    /// The provenance of the pixel at `column` in this tile's row, whose
    /// colour is `colour`, reading the tile's pattern with `peek`.
    pub(super) fn origin(&self, column: u8, colour: u8, peek: impl Fn(u16) -> u8) -> TileOrigin {
        let pattern_address = self.pattern_address & !0x0007;
        TileOrigin {
            nametable_address: self.nametable_address,
            tile: self.tile,
            attribute_address: self.attribute_address,
            attribute: self.attribute,
            palette: self.palette,
            pattern_address,
            pattern: tile_pattern(pattern_address, peek),
            row: self.pattern_address.to_le_bytes()[0] & 0x07,
            column,
            colour,
        }
    }
}

/// The tile being fetched and the shift registers being drawn from.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub(super) struct Background {
    /// The tile being fetched.
    pub(super) fetch: TileFetch,
    /// The tiles in the shift registers: the one in the high half, being
    /// drawn, and the one in the low half, next.
    loaded: [TileFetch; 2],
    /// Shifts since the last reload, which with the fine X scroll say which
    /// of the loaded tiles the current pixel is from.
    shifts: u8,
    /// Pattern bitplane 0 of the tile's current row.
    pub(super) pattern_low: u8,
    /// Pattern bitplane 1 of the tile's current row.
    pub(super) pattern_high: u8,
    shift_pattern_low: u16,
    shift_pattern_high: u16,
    /// The palette number, one bit per pixel like the pattern, so it shifts
    /// in step with it.
    shift_palette_low: u16,
    shift_palette_high: u16,
    /// The palette number last loaded, which shifts in behind it.
    palette_latch: u8,
}

impl Background {
    /// Moves every shift register on by one pixel.
    pub(super) fn shift(&mut self) {
        let latch = |bit: u8| u16::from(self.palette_latch & bit != 0);
        self.shift_pattern_low <<= 1;
        self.shift_pattern_high = (self.shift_pattern_high << 1) | 1;
        self.shift_palette_low = (self.shift_palette_low << 1) | latch(1);
        self.shift_palette_high = (self.shift_palette_high << 1) | latch(2);
        self.shifts = self.shifts.saturating_add(1);
    }

    /// Loads the fetched tile into the low half of the shift registers.
    pub(super) fn reload(&mut self) {
        let spread = |bit: u8| if bit == 0 { 0x00 } else { 0xFF };
        self.shift_pattern_low = (self.shift_pattern_low & 0xFF00) | u16::from(self.pattern_low);
        self.shift_pattern_high = (self.shift_pattern_high & 0xFF00) | u16::from(self.pattern_high);
        self.shift_palette_low = (self.shift_palette_low & 0xFF00) | spread(self.fetch.palette & 1);
        self.shift_palette_high =
            (self.shift_palette_high & 0xFF00) | spread(self.fetch.palette & 2);
        self.palette_latch = self.fetch.palette;
        self.loaded = [self.loaded[1], self.fetch];
        self.shifts = 0;
    }

    /// The current pixel: `(palette, colour)`, where colour 0 is transparent.
    pub(super) fn pixel(&self, fine_x: u8) -> (u8, u8) {
        let mux = 0x8000 >> fine_x;
        let bit = |register: u16| u8::from(register & mux != 0);
        let colour = bit(self.shift_pattern_low) | (bit(self.shift_pattern_high) << 1);
        let palette = bit(self.shift_palette_low) | (bit(self.shift_palette_high) << 1);
        (palette, colour)
    }

    /// The tile the current pixel comes from, and its column there; `None`
    /// if it comes from neither loaded tile, as when rendering was switched
    /// on partway along a line.
    pub(super) fn source(&self, fine_x: u8) -> Option<(&TileFetch, u8)> {
        match fine_x + self.shifts {
            offset @ 0..=7 => Some((&self.loaded[0], offset)),
            offset @ 8..=15 => Some((&self.loaded[1], offset - 8)),
            _ => None,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn loaded(palette: u8, low: u8, high: u8) -> Background {
        let mut background = Background {
            fetch: TileFetch {
                palette,
                ..TileFetch::default()
            },
            pattern_low: low,
            pattern_high: high,
            ..Background::default()
        };
        background.reload();
        for _ in 0..8 {
            background.shift();
        }
        background
    }

    #[test]
    fn pixels_come_out_left_to_right() {
        let mut background = loaded(0b10, 0b1000_0001, 0b1100_0000);
        let mut row = Vec::new();
        for _ in 0..8 {
            row.push(background.pixel(0));
            background.shift();
        }
        assert_eq!(
            row,
            [
                (2, 3),
                (2, 2),
                (2, 0),
                (2, 0),
                (2, 0),
                (2, 0),
                (2, 0),
                (2, 1)
            ]
        );
    }

    #[test]
    fn colour_2_shifts_in_behind_the_last_tile() {
        let mut background = loaded(0b10, 0, 0);
        for _ in 0..8 {
            background.shift();
        }
        assert_eq!(background.pixel(0), (2, 2));
    }

    #[test]
    fn fine_x_selects_a_later_pixel() {
        let background = loaded(0b01, 0b0010_0000, 0);
        assert_eq!(background.pixel(2), (1, 1));
        assert_eq!(background.pixel(1), (1, 0));
    }

    #[test]
    fn the_source_is_the_tile_the_pixel_came_from() {
        // Two tiles fetched as on a line: A, then 8 shifts later B, each with
        // one opaque pixel at its own column, and a different palette.
        let mut background = Background::default();
        for (tile, column, palette) in [(0xA0, 2, 1), (0xB0, 5, 2)] {
            for _ in 0..8 {
                background.shift();
            }
            background.fetch = TileFetch {
                tile,
                palette,
                ..TileFetch::default()
            };
            background.pattern_low = 0x80 >> column;
            background.pattern_high = 0;
            background.reload();
        }
        for step in 0..8 {
            for fine_x in 0..8 {
                let (palette, colour) = background.pixel(fine_x);
                let (tile, column) = background.source(fine_x).unwrap();
                let opaque = matches!((tile.tile, column), (0xA0, 2) | (0xB0, 5));
                assert_eq!(colour == 1, opaque, "step {step}, fine x {fine_x}");
                assert_eq!(palette, tile.palette, "step {step}, fine x {fine_x}");
            }
            background.shift();
        }
    }
}
