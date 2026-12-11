//! The PPU's 15-bit VRAM address registers, `v` and `t`.
//!
//! While rendering, the current address `v` doubles as the scroll position:
//!
//! ```text
//! yyy NN YYYYY XXXXX
//! ||| || ||||| +++++-- coarse X: tile column, 0-31
//! ||| || +++++-------- coarse Y: tile row, 0-29
//! ||| ++-------------- nametable select
//! +++----------------- fine Y: pixel row within the tile, 0-7
//! ```
//!
//! The temporary address `t` holds the scroll written through `$2000`, `$2005`
//! and `$2006` until the PPU copies it into `v`.
//!
//! Reference: <https://www.nesdev.org/wiki/PPU_scrolling>

#![expect(
    clippy::unusual_byte_groupings,
    reason = "binary literals are grouped by field (yyy NN YYYYY XXXXX), as in the layout above"
)]

use serde::{Deserialize, Serialize};

const COARSE_X: u16 = 0b000_00_00000_11111;
const COARSE_Y: u16 = 0b000_00_11111_00000;
const NAMETABLE_X: u16 = 0b000_01_00000_00000;
const NAMETABLE_Y: u16 = 0b000_10_00000_00000;
const FINE_Y: u16 = 0b111_00_00000_00000;
const HORIZONTAL: u16 = NAMETABLE_X | COARSE_X;
const VERTICAL: u16 = FINE_Y | NAMETABLE_Y | COARSE_Y;

/// A 15-bit VRAM address in the PPU's scroll layout.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default, Serialize, Deserialize)]
pub(super) struct VramAddress(u16);

impl VramAddress {
    /// All 15 bits, in the scroll layout.
    pub(super) fn bits(self) -> u16 {
        self.0
    }

    /// The 14-bit address that goes out on the PPU's bus.
    pub(super) fn bus_address(self) -> u16 {
        self.0 & 0x3FFF
    }

    /// The tile column.
    pub(super) fn coarse_x(self) -> u16 {
        self.0 & COARSE_X
    }

    /// The tile row.
    pub(super) fn coarse_y(self) -> u16 {
        (self.0 & COARSE_Y) >> 5
    }

    /// The pixel row within the tile.
    pub(super) fn fine_y(self) -> u16 {
        self.0 >> 12
    }

    /// The nametable byte for the current tile.
    pub(super) fn tile_address(self) -> u16 {
        0x2000 | (self.0 & 0x0FFF)
    }

    /// The attribute byte covering the current tile's 32×32-pixel area.
    pub(super) fn attribute_address(self) -> u16 {
        0x23C0 | (self.0 & 0x0C00) | ((self.coarse_y() >> 2) << 3) | (self.coarse_x() >> 2)
    }

    /// Which 2-bit palette field of the attribute byte covers the current tile.
    pub(super) fn attribute_shift(self) -> u16 {
        ((self.coarse_y() & 2) << 1) | (self.coarse_x() & 2)
    }

    /// Adds `amount` (1 or 32) after a `$2007` access, wrapping at 15 bits.
    pub(super) fn advance(&mut self, amount: u16) {
        self.0 = self.0.wrapping_add(amount) & 0x7FFF;
    }

    /// Moves to the next tile column, into the next nametable after column 31.
    pub(super) fn increment_x(&mut self) {
        if self.coarse_x() == 31 {
            self.0 = (self.0 & !COARSE_X) ^ NAMETABLE_X;
        } else {
            self.0 += 1;
        }
    }

    /// Moves to the next pixel row. After row 29 of tiles (the last on screen)
    /// it switches to the next nametable vertically; rows 30 and 31 hold
    /// attributes, and scrolling into them wraps without switching.
    pub(super) fn increment_y(&mut self) {
        if self.fine_y() < 7 {
            self.0 += 1 << 12;
            return;
        }
        self.0 &= !FINE_Y;
        let coarse_y = match self.coarse_y() {
            29 => {
                self.0 ^= NAMETABLE_Y;
                0
            }
            31 => 0,
            row => row + 1,
        };
        self.0 = (self.0 & !COARSE_Y) | (coarse_y << 5);
    }

    /// Copies the horizontal scroll from `t` at the end of each scanline.
    pub(super) fn copy_horizontal(&mut self, t: Self) {
        self.0 = (self.0 & !HORIZONTAL) | (t.0 & HORIZONTAL);
    }

    /// Copies the vertical scroll from `t` before a frame starts.
    pub(super) fn copy_vertical(&mut self, t: Self) {
        self.0 = (self.0 & !VERTICAL) | (t.0 & VERTICAL);
    }

    /// `$2000` write: the base nametable.
    pub(super) fn set_nametable(&mut self, select: u8) {
        self.0 = (self.0 & !(NAMETABLE_X | NAMETABLE_Y)) | (u16::from(select & 0b11) << 10);
    }

    /// First `$2005` write: the horizontal scroll's tile column.
    pub(super) fn set_coarse_x(&mut self, scroll_x: u8) {
        self.0 = (self.0 & !COARSE_X) | u16::from(scroll_x >> 3);
    }

    /// Second `$2005` write: the vertical scroll, in tiles and pixel rows.
    pub(super) fn set_scroll_y(&mut self, scroll_y: u8) {
        let fine = u16::from(scroll_y & 0b111) << 12;
        let coarse = u16::from(scroll_y >> 3) << 5;
        self.0 = (self.0 & !(FINE_Y | COARSE_Y)) | fine | coarse;
    }

    /// First `$2006` write: the high six bits. Bit 14 is cleared.
    pub(super) fn set_high_byte(&mut self, high: u8) {
        self.0 = (self.0 & 0x00FF) | (u16::from(high & 0x3F) << 8);
    }

    /// Second `$2006` write: the low byte.
    pub(super) fn set_low_byte(&mut self, low: u8) {
        self.0 = (self.0 & 0x7F00) | u16::from(low);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn increment_x_wraps_into_the_next_nametable() {
        let mut v = VramAddress(0b000_00_00000_11111);
        v.increment_x();
        assert_eq!(v, VramAddress(0b000_01_00000_00000));
    }

    #[test]
    fn increment_y_steps_fine_then_coarse() {
        let mut v = VramAddress(0b110_00_00011_00000);
        v.increment_y();
        assert_eq!(v, VramAddress(0b111_00_00011_00000));
        v.increment_y();
        assert_eq!(v, VramAddress(0b000_00_00100_00000));
    }

    #[test]
    fn increment_y_switches_nametable_after_row_29_but_not_31() {
        let mut v = VramAddress(0b111_00_11101_00000);
        v.increment_y();
        assert_eq!(v, VramAddress(0b000_10_00000_00000));
        let mut v = VramAddress(0b111_00_11111_00000);
        v.increment_y();
        assert_eq!(v, VramAddress(0b000_00_00000_00000));
    }

    #[test]
    fn scroll_writes_fill_t() {
        let mut t = VramAddress::default();
        t.set_nametable(0b10);
        t.set_coarse_x(0b0111_1101);
        t.set_scroll_y(0b0101_1110);
        assert_eq!(t, VramAddress(0b110_10_01011_01111));
    }

    #[test]
    fn address_writes_fill_t_and_clear_bit_14() {
        let mut t = VramAddress(0x7FFF);
        t.set_high_byte(0xFF);
        t.set_low_byte(0x12);
        assert_eq!(t, VramAddress(0x3F12));
    }

    #[test]
    fn attribute_address_and_shift() {
        // Tile column 13, row 9 of the nametable at $2400.
        let v = VramAddress(0b000_01_01001_01101);
        assert_eq!(v.tile_address(), 0x2400 + 9 * 32 + 13);
        assert_eq!(v.attribute_address(), 0x27C0 + 2 * 8 + 3);
        assert_eq!(
            v.attribute_shift(),
            0,
            "top-left quadrant of its 4×4-tile area"
        );
        let bottom_right = VramAddress(0b000_00_01010_01110);
        assert_eq!(bottom_right.attribute_shift(), 6);
    }
}
