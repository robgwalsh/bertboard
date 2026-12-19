//! The sprites as they were drawn: the pattern rows the PPU fetched for each
//! OAM entry since this frame's rendering began.
//!
//! Character memory as mapped when a frame ends need not be what its sprites
//! were drawn from: a game that switches banks partway down the frame (for a
//! status bar, say) leaves other tiles mapped. The PPU fetches each line's
//! sprites' rows itself, so it keeps what it fetched, by OAM entry, and a
//! tool shows each sprite from those, falling back to memory as mapped now
//! for rows not fetched this frame (sprites off the picture, those past the
//! eighth on a line, or a frame not finished). Like pixel provenance, this is
//! an observer's business, left out of save states.
//!
//! References:
//! - <https://www.nesdev.org/wiki/PPU_sprite_evaluation>
//! - <https://www.nesdev.org/wiki/PPU_OAM>

use super::OAM_LEN;

/// Sprites in OAM.
const SPRITES: usize = OAM_LEN / 4;

/// Rows in the tallest sprite.
const ROWS: usize = 16;

/// Bytes kept for each sprite: two bitplanes for each of its rows.
pub(super) const SPRITE_PATTERN_LEN: usize = ROWS * 2;

/// Where a sprite's pattern starts and how tall it is, which a row fetched
/// must agree with to stand for it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
struct Shape {
    /// The address of the low bitplane of its top row.
    base: u16,
    tall: bool,
}

impl Shape {
    /// The shape of the sprite with tile number `tile`, and the row of it
    /// that the pattern at `address` is (`address` is a row's low bitplane).
    fn of_fetch(address: u16, tall: bool) -> (Self, usize) {
        let fine = usize::from(address & 0x0007);
        if tall {
            let lower = usize::from((address >> 4) & 1);
            (
                Self {
                    base: address & !0x0017,
                    tall,
                },
                lower * 8 + fine,
            )
        } else {
            (
                Self {
                    base: address & !0x0007,
                    tall,
                },
                fine,
            )
        }
    }

    /// The shape OAM's `tile` has now, from `table` for 8×8 sprites.
    fn of_tile(tile: u8, tall: bool, table: u16) -> Self {
        let tile = u16::from(tile);
        let base = if tall {
            ((tile & 1) << 12) | ((tile & 0xFE) << 4)
        } else {
            table | (tile << 4)
        };
        Self { base, tall }
    }

    /// The address of row `row`'s low bitplane.
    fn row_address(self, row: usize) -> u16 {
        let row = u16::try_from(row).unwrap_or_default();
        self.base + (row / 8) * 16 + row % 8
    }
}

/// One OAM entry's rows fetched this frame.
#[derive(Debug, Clone, Copy, Default)]
struct Drawn {
    shape: Shape,
    rows: [[u8; 2]; ROWS],
    /// Bit `n` is set once row `n` has been fetched.
    fetched: u16,
}

/// Every OAM entry's rows fetched this frame.
#[derive(Debug, Clone)]
pub(super) struct DrawnSprites(Box<[Drawn; SPRITES]>);

impl Default for DrawnSprites {
    fn default() -> Self {
        Self(Box::new([Drawn::default(); SPRITES]))
    }
}

impl DrawnSprites {
    /// Forgets the last frame's rows, as a new frame's rendering begins.
    pub(super) fn clear(&mut self) {
        for drawn in self.0.as_mut() {
            drawn.fetched = 0;
        }
    }

    /// Keeps the row OAM entry `index` was drawn with: the two bitplanes
    /// fetched at `address` and eight bytes on. A row of another tile than
    /// the rows kept for the entry (OAM rewritten partway down the frame)
    /// replaces them.
    pub(super) fn keep(&mut self, index: u8, address: u16, tall: bool, planes: [u8; 2]) {
        let Some(drawn) = self.0.get_mut(usize::from(index)) else {
            return;
        };
        let (shape, row) = Shape::of_fetch(address, tall);
        if drawn.shape != shape {
            *drawn = Drawn {
                shape,
                ..Drawn::default()
            };
        }
        if let Some(kept) = drawn.rows.get_mut(row) {
            *kept = planes;
            drawn.fetched |= 1 << row;
        }
    }

    /// Each sprite's pattern, [`SPRITE_PATTERN_LEN`] bytes each in OAM's
    /// order: its rows' two bitplanes, top to bottom as in memory (before
    /// flipping), 8×8 sprites leaving the last eight rows clear. Rows drawn
    /// this frame are as they were fetched; the rest as `peek` reads them now.
    pub(super) fn patterns(
        &self,
        oam: &[u8; OAM_LEN],
        tall: bool,
        table: u16,
        peek: impl Fn(u16) -> u8,
    ) -> Box<[u8]> {
        let rows = if tall { ROWS } else { ROWS / 2 };
        let mut out = vec![0; SPRITES * SPRITE_PATTERN_LEN];
        let (entries, _) = oam.as_chunks::<4>();
        let (patterns, _) = out.as_chunks_mut::<SPRITE_PATTERN_LEN>();
        for ((&[_, tile, _, _], drawn), pattern) in entries.iter().zip(self.0.iter()).zip(patterns)
        {
            let shape = Shape::of_tile(tile, tall, table);
            let (planes, _) = pattern.as_chunks_mut::<2>();
            for (row, planes) in planes.iter_mut().take(rows).enumerate() {
                let address = shape.row_address(row);
                *planes = if drawn.shape == shape && drawn.fetched & (1 << row) != 0 {
                    drawn.rows[row]
                } else {
                    [peek(address), peek(address + 8)]
                };
            }
        }
        out.into_boxed_slice()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn oam(entries: &[(usize, u8)]) -> [u8; OAM_LEN] {
        let mut oam = [0xFF; OAM_LEN];
        for &(index, tile) in entries {
            oam[index * 4 + 1] = tile;
        }
        oam
    }

    /// Memory as mapped now: each byte its address's low byte.
    fn now(address: u16) -> u8 {
        address.to_le_bytes()[0]
    }

    #[test]
    fn rows_drawn_win_over_memory_as_mapped_now() {
        let mut drawn = DrawnSprites::default();
        // Entry 3, 8×8 tile $12 from $1000: its row 5 was drawn from other bytes.
        drawn.keep(3, 0x1125, false, [0xAA, 0x55]);
        let patterns = drawn.patterns(&oam(&[(3, 0x12)]), false, 0x1000, now);
        let sprite = &patterns[3 * SPRITE_PATTERN_LEN..4 * SPRITE_PATTERN_LEN];
        assert_eq!(sprite[10..12], [0xAA, 0x55], "row 5 as drawn");
        assert_eq!(sprite[0..2], [0x20, 0x28], "row 0 as mapped now");
        assert_eq!(sprite[16..], [0; 16], "an 8×8 sprite has no lower rows");
    }

    #[test]
    fn tall_sprites_keep_both_tiles_rows() {
        let mut drawn = DrawnSprites::default();
        // Entry 0, 8×16 tile $43: $1000's tiles $42 and $43; row 11 is the
        // second tile's row 3.
        drawn.keep(0, 0x1433, true, [1, 2]);
        drawn.keep(0, 0x1420, true, [3, 4]);
        let patterns = drawn.patterns(&oam(&[(0, 0x43)]), true, 0, now);
        assert_eq!(patterns[22..24], [1, 2]);
        assert_eq!(patterns[0..2], [3, 4]);
        assert_eq!(patterns[2..4], [0x21, 0x29], "row 1, not drawn");
    }

    #[test]
    fn rows_of_another_tile_or_frame_are_not_used() {
        let mut drawn = DrawnSprites::default();
        drawn.keep(1, 0x0100, false, [9, 9]);
        let patterns = drawn.patterns(&oam(&[(1, 0x11)]), false, 0, now);
        assert_eq!(patterns[32..34], [0x10, 0x18], "OAM holds another tile now");
        drawn.clear();
        let patterns = drawn.patterns(&oam(&[(1, 0x10)]), false, 0, now);
        assert_eq!(patterns[32..34], [0x00, 0x08], "a new frame");
    }
}
