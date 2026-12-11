//! Sprites: choosing up to eight per scanline, and drawing them, dot by dot.
//!
//! On each visible line the PPU prepares the sprites of the *next* line in
//! secondary OAM, 32 bytes with an address of their own:
//!
//! - Dots 1–64 fill secondary OAM with `$FF`, a byte every other dot.
//! - Dots 65–256 evaluate. Odd dots read a byte of OAM at OAMADDR; even
//!   dots write it to secondary OAM and decide what OAMADDR does next. A
//!   Y in range of the line starts a copy of the entry's four bytes, the
//!   first entry processed on dot 66 being "sprite zero" for the line
//!   after. Once secondary OAM holds eight sprites its address wraps and
//!   freezes, writes become reads, and the search for a ninth goes on with
//!   the hardware's bug: an entry out of range moves OAMADDR on by 5, not
//!   4, stepping through the bytes within entries as well as the entries.
//!   Once OAMADDR wraps past the end of OAM, evaluation is over.
//! - Dots 257–320 fetch the eight slots of secondary OAM, eight dots each:
//!   Y, tile, attributes, then X five times, with the pattern's two
//!   bitplanes fetched alongside. A slot whose Y is not in range of the line
//!   (empty slots hold `$FF`) is loaded transparent. OAMADDR is held at 0.
//! - Dots 321–340 read the first byte of secondary OAM.
//!
//! The byte last read from either OAM is the *OAM buffer*, which `$2004`
//! reads return during rendering. OAMADDR is the evaluator's own pointer,
//! so OAM that is not aligned to its entries when evaluation starts is
//! evaluated misaligned: a Y out of range moves on by 4 and drops the low
//! two bits (`+4 & !3`), an X out of range by 1 and the same (`+1 & !3`),
//! which realigns it.
//!
//! The pre-render line does not clear or evaluate, but fetches what
//! secondary OAM holds, comparing Y against line 5 (261 in eight bits), so
//! sprites can show on line 0.
//!
//! Each of the eight sprite units holds an X counter, which counts down
//! every visible dot, rendering or not, until it reaches 0 and the unit
//! starts drawing, shifting a pixel out of its pattern each dot while
//! rendering. Dot 340 sets every unit counting again, if rendering then.
//!
//! Switching rendering off while OAM is busy and on again corrupts a row of
//! OAM ([`Evaluator::corrupt`]; the PPU decides when).
//!
//! References:
//! - <https://www.nesdev.org/wiki/PPU_OAM>
//! - <https://www.nesdev.org/wiki/PPU_sprite_evaluation>
//! - AccuracyCoin's sprite evaluation, `$2004` and OAM2 tests, whose notes
//!   and answer keys give the buffer's value on every dot of a line.

use serde::{Deserialize, Serialize};

use super::provenance::{SpriteOrigin, tile_pattern};

/// Bytes of object attribute memory: 64 sprites of 4 bytes each.
pub(super) const OAM_LEN: usize = 256;

/// Bytes of secondary OAM: eight sprites.
const OAM2_LEN: usize = 32;

/// The most sprites one scanline can show.
pub(super) const SPRITES_PER_LINE: usize = 8;

/// Attribute byte (byte 2 of an OAM entry): the bits that exist in OAM.
pub(super) const ATTRIBUTE_BITS: u8 = 0b1110_0011;
const ATTRIBUTE_PALETTE: u8 = 0b0000_0011;
const ATTRIBUTE_BEHIND_BACKGROUND: u8 = 0b0010_0000;
const ATTRIBUTE_FLIP_X: u8 = 0b0100_0000;
const ATTRIBUTE_FLIP_Y: u8 = 0b1000_0000;

/// The dot whose evaluation decides whether the next line has a sprite 0.
const SPRITE_ZERO_DOT: u16 = 66;

/// Whether a sprite at `y` covers the line after `line`. The PPU compares
/// the low eight bits of the line number, without wrapping: a sprite at
/// Y = `$FF` covers no line, and the pre-render line (261) counts as 5.
pub(super) fn in_range(line: u16, y: u8, height: u8) -> bool {
    let [line, _] = line.to_le_bytes();
    line.checked_sub(y).is_some_and(|row| row < height)
}

/// Which byte of an entry the evaluator takes the byte it reads to be.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
enum Byte {
    #[default]
    Y,
    Tile,
    Attributes,
    X,
}

/// Secondary OAM and the evaluator that fills it.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[expect(
    clippy::struct_excessive_bools,
    reason = "the evaluator's latches are set and cleared independently: secondary OAM can fill before OAM is searched through, or not"
)]
pub(super) struct Evaluator {
    oam2: [u8; OAM2_LEN],
    /// Each slot's entry number in OAM, for observers: where its Y was read.
    sources: [u8; SPRITES_PER_LINE],
    /// Secondary OAM's address, 0–31.
    address: u8,
    /// The address wrapped: it cannot move until a dot clears this.
    overflowed: bool,
    /// The byte last read from either OAM: what `$2004` reads while
    /// rendering.
    pub(super) buffer: u8,
    /// The byte read from OAM on the last odd dot of evaluation.
    read: u8,
    byte: Byte,
    /// Eight sprites are in secondary OAM: writes have become reads.
    full: bool,
    /// OAMADDR wrapped: evaluation is over for this line.
    done: bool,
    /// The first entry evaluated this line is in range of the next.
    sprite_zero_next: bool,
}

impl Default for Evaluator {
    fn default() -> Self {
        Self {
            oam2: [0xFF; OAM2_LEN],
            sources: [0; SPRITES_PER_LINE],
            address: 0,
            overflowed: false,
            buffer: 0,
            read: 0,
            byte: Byte::Y,
            full: false,
            done: false,
            sprite_zero_next: false,
        }
    }
}

impl Evaluator {
    /// Moves secondary OAM's address on, unless it is frozen. Wrapping
    /// freezes it.
    fn advance(&mut self) {
        if self.overflowed {
            return;
        }
        self.address = (self.address + 1) % 32;
        if self.address == 0 {
            self.overflowed = true;
        }
    }

    /// The address as it is, for the clearing dots, which never freeze it.
    fn advance_clearing(&mut self) {
        self.address = (self.address + 1) % 32;
    }

    /// Lets secondary OAM's address move again (dots 63, 255 and 339).
    pub(super) fn thaw(&mut self) {
        self.overflowed = false;
    }

    /// The secondary OAM address, for the OAM corruption the PPU suffers
    /// when rendering stops mid-line.
    pub(super) fn address(&self) -> u8 {
        self.address
    }

    /// The byte secondary OAM holds at the address.
    fn current(&self) -> u8 {
        self.oam2[usize::from(self.address)]
    }

    /// One dot of clearing (1–64): odd dots read `$FF`, even dots write it,
    /// from the start of secondary OAM.
    pub(super) fn clear(&mut self, dot: u16) {
        if dot == 1 {
            self.address = 0;
        }
        self.buffer = 0xFF;
        if dot.is_multiple_of(2) {
            self.oam2[usize::from(self.address)] = 0xFF;
            self.advance_clearing();
        }
    }

    /// Starts evaluating, on dot 65, from the start of secondary OAM, even
    /// if switching rendering off cut the clearing short.
    pub(super) fn begin(&mut self) {
        self.address = 0;
        self.byte = Byte::Y;
        self.full = false;
        self.done = false;
        self.sprite_zero_next = false;
    }

    /// One dot of evaluation (65–256) for the line after `line`, with
    /// OAMADDR `oam_address`. Returns whether a ninth sprite was found.
    pub(super) fn evaluate(
        &mut self,
        oam: &[u8; OAM_LEN],
        oam_address: &mut u8,
        line: u16,
        height: u8,
        dot: u16,
    ) -> bool {
        if !dot.is_multiple_of(2) {
            self.read = oam[usize::from(*oam_address)];
            self.buffer = self.read;
            return false;
        }
        if self.full || self.done {
            self.buffer = self.current();
        } else {
            self.oam2[usize::from(self.address)] = self.read;
        }
        let value = self.read;
        let mut overflow = false;
        let old = u16::from(*oam_address);
        let new = match self.byte {
            Byte::Y if self.done => old + 4,
            Byte::Y if in_range(line, value, height) => {
                if self.full {
                    overflow = true;
                } else {
                    if dot == SPRITE_ZERO_DOT {
                        self.sprite_zero_next = true;
                    }
                    self.sources[usize::from(self.address / 4)] = *oam_address / 4;
                    self.copy_byte();
                }
                self.byte = Byte::Tile;
                old + 1
            }
            // The bug: n moves on and so does m, without carrying into n.
            Byte::Y if self.full => ((old + 4) & !3) | ((old + 1) & 3),
            Byte::Y => (old + 4) & !3,
            Byte::Tile | Byte::Attributes => {
                self.copy_byte();
                self.byte = if self.byte == Byte::Tile {
                    Byte::Attributes
                } else {
                    Byte::X
                };
                old + 1
            }
            Byte::X => {
                let next = if in_range(line, value, height) {
                    old + 1
                } else {
                    (old + 1) & !3
                };
                // Once a ninth sprite has been read through, the search stops.
                let ninth = self.full;
                self.copy_byte();
                self.done |= ninth;
                self.byte = Byte::Y;
                next
            }
        };
        let [low, carry] = new.to_le_bytes();
        *oam_address = low;
        if carry != 0 {
            self.done = true;
        }
        overflow
    }

    /// The write side of copying a byte: the address moves on, and once it
    /// wraps, secondary OAM is full.
    fn copy_byte(&mut self) {
        if self.full {
            return;
        }
        self.advance();
        if self.overflowed {
            self.full = true;
        }
    }

    /// Whether the line after the one evaluated has a sprite 0.
    pub(super) fn sprite_zero_next(&self) -> bool {
        self.sprite_zero_next
    }

    /// Starts fetching, on dot 257: the address goes back to 0.
    pub(super) fn begin_fetch(&mut self) {
        self.address = 0;
    }

    /// One dot of fetching (257–320), step `step` (0–7) of a slot: reads
    /// a byte of secondary OAM. Y, tile and attributes move the address on
    /// after them, X does not until the slot's last dot.
    pub(super) fn fetch(&mut self, step: u16) -> u8 {
        let value = self.current();
        self.buffer = value;
        if matches!(step, 0..=2 | 7) {
            self.advance();
        }
        value
    }

    /// One of dots 321–340, and dot 0: reading secondary OAM's address.
    pub(super) fn idle(&mut self) {
        self.buffer = self.current();
    }

    /// The entry number in OAM of the sprite fetched into slot `slot`.
    pub(super) fn source(&self, slot: usize) -> u8 {
        self.sources[slot]
    }

    /// OAM corruption: rendering came back on with the address at
    /// `seed`, so the first secondary OAM byte is copied over the seed's.
    pub(super) fn corrupt(&mut self, seed: u8) {
        self.oam2[usize::from(seed % 32)] = self.oam2[0];
    }
}

/// Where the low bitplane of a sprite's row on the next line is, and
/// whether the sprite covers that line at all. The high bitplane is 8
/// bytes later.
///
/// `table` is the pattern table for 8×8 sprites; 8×16 sprites choose theirs
/// with bit 0 of the tile number.
pub(super) fn pattern_address(entry: [u8; 4], line: u16, tall: bool, table: u16) -> (u16, bool) {
    let [y, tile, attributes, _] = entry;
    let height: u8 = if tall { 16 } else { 8 };
    let [line_low, _] = line.to_le_bytes();
    let mut row = u16::from(line_low.wrapping_sub(y) % height);
    if attributes & ATTRIBUTE_FLIP_Y != 0 {
        row = u16::from(height) - 1 - row;
    }
    let tile = u16::from(tile);
    let (table, tile) = if tall {
        ((tile & 1) << 12, (tile & 0xFE) + row / 8)
    } else {
        (table, tile)
    };
    (table | (tile << 4) | (row % 8), in_range(line, y, height))
}

/// One sprite unit: a sprite's row for the current line, an X counter and
/// a pattern being shifted out.
#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize)]
pub(super) struct SpriteUnit {
    /// The bytes fetched from secondary OAM: Y, tile, attributes, X.
    entry: [u8; 4],
    /// The entry's number in OAM.
    index: u8,
    /// Whether the slot held a sprite in range: otherwise it is transparent.
    present: bool,
    /// Where the row's low bitplane was fetched from.
    pattern_address: u16,
    /// Bitplanes of the sprite's row, flipped so bit 7 is the leftmost pixel.
    pattern_low: u8,
    pattern_high: u8,
    /// Counts down to the dot the sprite starts on.
    counter: u8,
    /// The counter reached 0: the unit is drawing.
    drawing: bool,
    /// Pixels shifted out so far.
    shifted: u8,
}

impl SpriteUnit {
    /// Loads a unit from secondary OAM's `entry`, OAM entry number `index`,
    /// and its pattern row, fetched from `pattern_address`. A unit that is
    /// not `present` keeps its counter but draws nothing.
    pub(super) fn load(
        &mut self,
        entry: [u8; 4],
        index: u8,
        present: bool,
        pattern_address: u16,
        [pattern_low, pattern_high]: [u8; 2],
    ) {
        let [_, _, attributes, x] = entry;
        let flip = |bits: u8| {
            if !present {
                0
            } else if attributes & ATTRIBUTE_FLIP_X == 0 {
                bits
            } else {
                bits.reverse_bits()
            }
        };
        *self = Self {
            entry,
            index,
            present,
            pattern_address,
            pattern_low: flip(pattern_low),
            pattern_high: flip(pattern_high),
            counter: x,
            drawing: self.drawing,
            shifted: 0,
        };
    }

    /// Dot 339 while rendering: the unit waits for its counter again.
    pub(super) fn arm(&mut self) {
        self.drawing = false;
    }

    /// A visible dot, rendering or not: the counter counts down, and at 0
    /// the unit starts drawing.
    pub(super) fn count(&mut self) {
        if self.drawing {
            return;
        }
        if self.counter == 0 {
            self.drawing = true;
        } else {
            self.counter -= 1;
        }
    }

    /// A visible dot while rendering: the drawing unit's next pixel.
    pub(super) fn shift(&mut self) {
        if self.drawing {
            self.shifted = self.shifted.saturating_add(1);
        }
    }

    /// The colour of the pixel the unit is putting out, 0 if none.
    fn colour(&self) -> u8 {
        if !self.drawing || self.shifted >= 8 {
            return 0;
        }
        let bit = |plane: u8| (plane >> (7 - self.shifted)) & 1;
        bit(self.pattern_low) | (bit(self.pattern_high) << 1)
    }

    /// The entry's number in OAM, if the unit holds a sprite.
    pub(super) fn index(&self) -> Option<u8> {
        self.present.then_some(self.index)
    }

    fn attributes(&self) -> u8 {
        self.entry[2]
    }

    /// The provenance of `pixel`, the pixel this unit is putting out,
    /// reading the sprite's tile with `peek`.
    pub(super) fn origin(&self, pixel: SpritePixel, peek: impl Fn(u16) -> u8) -> SpriteOrigin {
        let column = if self.attributes() & ATTRIBUTE_FLIP_X == 0 {
            self.shifted
        } else {
            7 - self.shifted
        };
        let pattern_address = self.pattern_address & !0x0007;
        SpriteOrigin {
            index: self.index,
            entry: self.entry,
            pattern_address,
            pattern: tile_pattern(pattern_address, peek),
            row: self.pattern_address.to_le_bytes()[0] & 0x07,
            column,
            palette: pixel.palette,
            colour: pixel.colour,
            behind_background: pixel.behind_background,
        }
    }
}

/// A sprite's pixel at some X position.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) struct SpritePixel {
    /// Sprite palette, 0-3.
    pub(super) palette: u8,
    /// Colour within the palette, 1-3 (0 is transparent and never returned).
    pub(super) colour: u8,
    pub(super) behind_background: bool,
    pub(super) is_sprite_zero: bool,
    /// The sprite unit it came from.
    pub(super) unit: usize,
}

/// The eight sprite units.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub(super) struct LineSprites {
    pub(super) units: [SpriteUnit; SPRITES_PER_LINE],
    /// Whether unit 0 holds the line's sprite 0.
    pub(super) has_sprite_zero: bool,
}

impl LineSprites {
    /// The frontmost opaque sprite pixel the units are putting out. Lower
    /// units are in front, whatever their background priority.
    pub(super) fn pixel(&self) -> Option<SpritePixel> {
        self.units.iter().enumerate().find_map(|(index, unit)| {
            let colour = unit.colour();
            (colour != 0).then_some(SpritePixel {
                palette: unit.attributes() & ATTRIBUTE_PALETTE,
                colour,
                behind_background: unit.attributes() & ATTRIBUTE_BEHIND_BACKGROUND != 0,
                is_sprite_zero: index == 0 && self.has_sprite_zero,
                unit: index,
            })
        })
    }

    /// Every visible dot: counters count down.
    pub(super) fn count(&mut self) {
        for unit in &mut self.units {
            unit.count();
        }
    }

    /// Every visible dot while rendering, after the pixel: drawing units
    /// shift.
    pub(super) fn shift(&mut self) {
        for unit in &mut self.units {
            unit.shift();
        }
    }

    /// Dot 339 while rendering.
    pub(super) fn arm(&mut self) {
        for unit in &mut self.units {
            unit.arm();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// OAM with every sprite parked off screen (Y = $FF) except `sprites`.
    fn oam(sprites: &[(usize, [u8; 4])]) -> [u8; OAM_LEN] {
        let mut oam = [0xFF; OAM_LEN];
        for &(index, entry) in sprites {
            oam[index * 4..index * 4 + 4].copy_from_slice(&entry);
        }
        oam
    }

    /// Clears and evaluates a whole line, from OAMADDR `start`. Returns the
    /// evaluator, OAMADDR after and the dot the overflow flag was set on.
    fn evaluate(oam: &[u8; OAM_LEN], line: u16, start: u8) -> (Evaluator, u8, Option<u16>) {
        let mut evaluator = Evaluator::default();
        for dot in 1..=64 {
            evaluator.clear(dot);
        }
        evaluator.begin();
        let mut address = start;
        let mut overflow = None;
        for dot in 65..=256 {
            if evaluator.evaluate(oam, &mut address, line, 8, dot) && overflow.is_none() {
                overflow = Some(dot);
            }
        }
        (evaluator, address, overflow)
    }

    #[test]
    fn copies_sprites_covering_the_next_line() {
        let oam = oam(&[(0, [10, 1, 0, 0]), (5, [3, 2, 0, 0]), (6, [11, 3, 0, 0])]);
        let (found, _, overflow) = evaluate(&oam, 10, 0);
        assert_eq!(found.oam2[..8], [10, 1, 0, 0, 3, 2, 0, 0]);
        assert_eq!(found.oam2[8..12], [0xFF; 4]);
        assert_eq!([found.source(0), found.source(1)], [0, 5]);
        assert!(found.sprite_zero_next());
        assert_eq!(overflow, None);
    }

    #[test]
    fn a_ninth_sprite_sets_overflow_where_it_is_read() {
        let sprites: Vec<_> = (0..9).map(|i| (i, [20, 0, 0, 0])).collect();
        let (found, _, overflow) = evaluate(&oam(&sprites), 20, 0);
        assert!(found.full);
        // Eight sprites take dots 65–128; the ninth's Y is judged on 130.
        assert_eq!(overflow, Some(130));
    }

    #[test]
    fn the_overflow_search_reads_the_wrong_bytes() {
        // Eight sprites on line 20, then entry 8 off the line. The bug makes
        // the search read entry 9's tile number, $14 = 20, as a Y coordinate.
        let mut sprites: Vec<_> = (0..8).map(|i| (i, [20, 0, 0, 0])).collect();
        sprites.push((9, [0xF0, 20, 0, 0]));
        assert!(evaluate(&oam(&sprites), 20, 0).2.is_some());
        // A real ninth sprite at entry 9 is missed: the search reads its tile.
        let mut sprites: Vec<_> = (0..8).map(|i| (i, [20, 0, 0, 0])).collect();
        sprites.push((9, [20, 0xF0, 0, 0]));
        assert_eq!(evaluate(&oam(&sprites), 20, 0).2, None);
    }

    #[test]
    fn misaligned_oam_realigns_on_a_y_out_of_range() {
        // From OAMADDR 1: an entry in range at 1, then $80 at 5 (out of
        // range), which moves OAMADDR to 8, where an aligned entry is.
        let mut oam = [0xFF; OAM_LEN];
        oam[1..5].copy_from_slice(&[0, 0xE3, 0, 0]);
        oam[5] = 0x80;
        oam[8..12].copy_from_slice(&[0, 0x11, 0, 0]);
        let (found, _, _) = evaluate(&oam, 0, 1);
        assert_eq!(found.oam2[..8], [0, 0xE3, 0, 0, 0, 0x11, 0, 0]);
        assert!(
            found.sprite_zero_next(),
            "the first entry processed is sprite 0"
        );
    }

    #[test]
    fn the_buffer_follows_the_reads() {
        let oam: [u8; OAM_LEN] = std::array::from_fn(|i| 0xFF - u8::try_from(i).unwrap_or(0));
        let mut evaluator = Evaluator::default();
        evaluator.begin();
        let mut address = 0;
        let mut buffer = Vec::new();
        for dot in 65..=70 {
            evaluator.evaluate(&oam, &mut address, 0x80, 8, dot);
            buffer.push(evaluator.buffer);
        }
        assert_eq!(buffer, [0xFF, 0xFF, 0xFB, 0xFB, 0xF7, 0xF7]);
    }

    #[test]
    fn pattern_address_handles_flips_and_tall_sprites() {
        // 8×8, tile $42, row 3 of the sprite at Y = 10, table $1000.
        assert_eq!(
            pattern_address([10, 0x42, 0, 0], 13, false, 0x1000),
            (0x1423, true)
        );
        assert_eq!(
            pattern_address([10, 0x42, ATTRIBUTE_FLIP_Y, 0], 13, false, 0x1000),
            (0x1424, true)
        );
        // 8×16, tile $43: the odd tile number selects $1000; row 11 is in the
        // bottom tile, $43.
        assert_eq!(
            pattern_address([10, 0x43, 0, 0], 21, true, 0),
            (0x1433, true)
        );
        assert_eq!(
            pattern_address([10, 0x43, ATTRIBUTE_FLIP_Y, 0], 21, true, 0),
            (0x1424, true)
        );
        assert!(!pattern_address([0xFF; 4], 21, false, 0).1, "an empty slot");
        assert!(
            pattern_address([2, 0, 0, 0], 261, false, 0).1,
            "the pre-render line compares as line 5"
        );
    }

    /// Units loaded with `sprites` (entry, OAM index, low bitplane), then
    /// armed, as at dot 339.
    fn line(sprites: &[([u8; 4], u8, u8)]) -> LineSprites {
        let mut line = LineSprites {
            has_sprite_zero: true,
            ..LineSprites::default()
        };
        for (unit, &(entry, index, low)) in line.units.iter_mut().zip(sprites) {
            unit.load(entry, index, true, 0, [low, 0]);
        }
        line.arm();
        line
    }

    /// The units' pixels across the line, rendering throughout.
    fn draw(line: &mut LineSprites) -> Vec<Option<(u8, bool)>> {
        (0..256)
            .map(|_| {
                line.count();
                let pixel = line.pixel().map(|p| (p.palette, p.is_sprite_zero));
                line.shift();
                pixel
            })
            .collect()
    }

    #[test]
    fn lower_units_win_and_transparent_pixels_show_through() {
        let mut line = line(&[
            ([0, 0, ATTRIBUTE_FLIP_X | 0b10, 8], 0, 0b0000_0001),
            ([0, 0, 0b01, 10], 1, 0b1111_1111),
        ]);
        let pixels = draw(&mut line);
        assert_eq!(
            pixels[8],
            Some((2, true)),
            "flipped: the right-hand bit is drawn first"
        );
        assert_eq!(pixels[9], None, "outside the back sprite");
        assert_eq!(
            pixels[10],
            Some((1, false)),
            "front sprite transparent here"
        );
        assert_eq!(pixels[18], None);
    }

    #[test]
    fn a_sprite_at_the_right_edge_is_cut_off_until_the_unit_is_reloaded() {
        let mut line = line(&[([0, 0, 0, 254], 0, 0xFF)]);
        let pixels = draw(&mut line);
        assert!(pixels[254].is_some() && pixels[255].is_some());
        assert!(pixels[..254].iter().all(Option::is_none));
        // Neither reloaded nor armed, the unit goes on with the sprite's
        // other six pixels at the start of the next line.
        let next = draw(&mut line);
        assert!(next[..6].iter().all(Option::is_some));
        assert_eq!(next[6], None);
    }

    #[test]
    fn units_not_armed_draw_at_once() {
        // Loaded but never armed on dot 339, the unit draws from x = 0.
        let mut line = LineSprites::default();
        line.units[0].load([0, 0, 0, 0x80], 0, true, 0, [0x80, 0]);
        line.units[0].drawing = true;
        assert!(draw(&mut line)[0].is_some());
    }

    #[test]
    fn origin_names_the_entry_and_the_column_after_flipping() {
        // A flipped sprite, OAM entry 7, at X = 100: its pattern's column 0
        // is drawn at X = 107.
        let mut line = line(&[([49, 0x42, ATTRIBUTE_FLIP_X | 0b11, 100], 7, 0x80)]);
        line.units[0].pattern_address = 0x1423;
        // Draw dots X = 0 to 106, then count for X = 107 and look there.
        for _ in 0..107 {
            line.count();
            line.shift();
        }
        line.count();
        let pixel = line.pixel().unwrap();
        let origin = line.units[0].origin(pixel, |addr| addr.to_le_bytes()[0]);
        assert_eq!((origin.index, origin.entry[1]), (7, 0x42));
        assert_eq!(
            (origin.pattern_address, origin.row, origin.column),
            (0x1420, 3, 0)
        );
        assert_eq!((origin.palette, origin.colour), (3, 1));
        assert_eq!(origin.pattern[..2], [0x20, 0x21]);
    }
}
