//! The bit layouts of the PPU's control, mask and status registers.
//!
//! Reference: <https://www.nesdev.org/wiki/PPU_registers>

use bitflags::bitflags;
use serde::{Deserialize, Serialize};

bitflags! {
    /// PPUCTRL (`$2000`), write-only.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default, Serialize, Deserialize)]
    pub(super) struct Control: u8 {
        /// Low bit of the base nametable (`$2400` when set).
        const NAMETABLE_X = 1 << 0;
        /// High bit of the base nametable (`$2800` when set).
        const NAMETABLE_Y = 1 << 1;
        /// `$2007` accesses add 32 (one row) to the address instead of 1.
        const INCREMENT_32 = 1 << 2;
        /// 8×8 sprites use the pattern table at `$1000` instead of `$0000`.
        const SPRITE_TABLE = 1 << 3;
        /// The background uses the pattern table at `$1000` instead of `$0000`.
        const BACKGROUND_TABLE = 1 << 4;
        /// Sprites are 8×16 instead of 8×8.
        const TALL_SPRITES = 1 << 5;
        /// Selects whether the PPU drives or reads its EXT pins (unused on the NES).
        const EXT_OUTPUT = 1 << 6;
        /// Assert /NMI while the vblank flag is set.
        const NMI_ENABLE = 1 << 7;
    }
}

bitflags! {
    /// PPUMASK (`$2001`), write-only.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default, Serialize, Deserialize)]
    pub(super) struct Mask: u8 {
        /// Output only the luma bits of each colour.
        const GRAYSCALE = 1 << 0;
        /// Draw the background in the leftmost 8 pixels.
        const BACKGROUND_LEFT = 1 << 1;
        /// Draw sprites in the leftmost 8 pixels.
        const SPRITES_LEFT = 1 << 2;
        /// Draw the background.
        const BACKGROUND = 1 << 3;
        /// Draw sprites.
        const SPRITES = 1 << 4;
        /// Emphasise red.
        const EMPHASIZE_RED = 1 << 5;
        /// Emphasise green.
        const EMPHASIZE_GREEN = 1 << 6;
        /// Emphasise blue.
        const EMPHASIZE_BLUE = 1 << 7;
    }
}

impl Mask {
    /// Whether the PPU is rendering: fetching tiles and moving its VRAM
    /// address. Either layer being enabled is enough.
    pub(super) fn rendering(self) -> bool {
        self.intersects(Self::BACKGROUND | Self::SPRITES)
    }
}

bitflags! {
    /// The three real bits of PPUSTATUS (`$2002`). The low five bits of a
    /// read come from the PPU's I/O latch.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default, Serialize, Deserialize)]
    pub(super) struct Status: u8 {
        /// More than eight sprites were found on a scanline (with the
        /// hardware's evaluation bug, see `sprites.rs`).
        const SPRITE_OVERFLOW = 1 << 5;
        /// An opaque pixel of sprite 0 overlapped an opaque background pixel.
        const SPRITE_ZERO_HIT = 1 << 6;
        /// Vertical blank has started and the flag has not been read since.
        const VBLANK = 1 << 7;
    }
}
