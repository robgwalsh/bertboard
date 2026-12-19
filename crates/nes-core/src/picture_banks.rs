//! Which character banks the picture was drawn with: the cartridge's map of
//! the pattern tables on each line of the frame, counted, so tools can show
//! the tiles most of the picture came from.
//!
//! A game that switches banks partway down the frame, for a status bar, has
//! other tiles mapped when the frame ends (some leave blank ones for the
//! border below), so the pattern tables as mapped then can be nothing like
//! the picture. The board notes the map in the middle of each visible line
//! that is drawn, away from the horizontal blank where games switch banks.
//! An observer's business, left out of save states.
//!
//! References:
//! - <https://www.nesdev.org/wiki/PPU_rendering>
//! - <https://www.nesdev.org/wiki/MMC3>

use crate::ppu::{Beam, LINES_PER_FRAME};

/// The pattern tables' windows, a kilobyte each: no board switches less.
pub(crate) const WINDOWS: usize = 8;

/// Bytes in one window.
pub(crate) const WINDOW: usize = 0x400;

/// Where each window of `$0000`–`$1FFF` lands in character memory.
pub(crate) type BankMap = [usize; WINDOWS];

/// The dot of a visible line at which its map is noted: mid-line, while the
/// background is being fetched.
const NOTED_DOT: u16 = 128;

/// The last visible line.
const LAST_VISIBLE_LINE: u16 = 239;

/// Each map the frame's lines were drawn with so far, and on how many lines.
#[derive(Debug, Clone, Default)]
pub(crate) struct PictureBanks {
    maps: Vec<(BankMap, u16)>,
}

impl PictureBanks {
    /// Notes the beam's place after a dot: a new frame's rendering forgets
    /// the last frame's lines, and the middle of a visible line being drawn
    /// counts the map `map` gives.
    pub(crate) fn after_dot(&mut self, beam: Beam, map: impl FnOnce() -> BankMap) {
        if beam.scanline == LINES_PER_FRAME - 1 && beam.dot == 1 {
            self.maps.clear();
        } else if beam.rendering && beam.scanline <= LAST_VISIBLE_LINE && beam.dot == NOTED_DOT {
            let map = map();
            match self.maps.iter_mut().find(|(seen, _)| *seen == map) {
                Some((_, lines)) => *lines += 1,
                None => self.maps.push((map, 1)),
            }
        }
    }

    /// The map most of the frame's lines so far were drawn with, the first
    /// of those tied; `None` before any line has been.
    pub(crate) fn most_drawn(&self) -> Option<BankMap> {
        let mut best: Option<(BankMap, u16)> = None;
        for &(map, lines) in &self.maps {
            if best.is_none_or(|(_, most)| lines > most) {
                best = Some((map, lines));
            }
        }
        best.map(|(map, _)| map)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(scanline: u16, dot: u16) -> Beam {
        Beam {
            scanline,
            dot,
            rendering: true,
        }
    }

    const PLAYFIELD: BankMap = [0, 1, 2, 3, 4, 5, 6, 7];
    const STATUS: BankMap = [8, 9, 10, 11, 4, 5, 6, 7];

    #[test]
    fn the_map_of_most_lines_wins() {
        let mut banks = PictureBanks::default();
        assert_eq!(banks.most_drawn(), None);
        for line in 0..=LAST_VISIBLE_LINE {
            let map = if line < 190 { PLAYFIELD } else { STATUS };
            banks.after_dot(at(line, NOTED_DOT), || map);
            // Other dots, and lines past the picture, are not counted.
            banks.after_dot(at(line, NOTED_DOT + 1), || STATUS);
        }
        banks.after_dot(at(240, NOTED_DOT), || STATUS);
        assert_eq!(banks.most_drawn(), Some(PLAYFIELD));
    }

    #[test]
    fn lines_not_drawn_and_last_frames_lines_do_not_count() {
        let mut banks = PictureBanks::default();
        banks.after_dot(at(10, NOTED_DOT), || PLAYFIELD);
        banks.after_dot(at(LINES_PER_FRAME - 1, 1), || STATUS);
        assert_eq!(banks.most_drawn(), None, "a new frame");
        let off = Beam {
            rendering: false,
            ..at(11, NOTED_DOT)
        };
        banks.after_dot(off, || STATUS);
        assert_eq!(banks.most_drawn(), None, "rendering off draws no tiles");
    }
}
