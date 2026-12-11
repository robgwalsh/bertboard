//! Pixel provenance: what decided one pixel's colour, recorded by the PPU at
//! the dot it draws the pixel.
//!
//! The background shift registers carry, beside the pattern bits, where each
//! tile was fetched from, and the sprite units remember their OAM entries, so
//! a probed pixel names the exact nametable byte, attribute byte, pattern row
//! and sprite that drew it, even when the game changes the scroll or switches
//! banks partway down the frame. Probing is an observer's business: it costs
//! a comparison per pixel, reads memory without side effects, and is left
//! out of save states.
//!
//! References:
//! - <https://www.nesdev.org/wiki/PPU_rendering>
//! - <https://www.nesdev.org/wiki/PPU_palettes>
//! - <https://www.nesdev.org/wiki/PPU_attribute_tables>

/// Which layer gave a pixel its colour.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum PixelSource {
    /// An opaque background pixel with no sprite in front of it.
    Background,
    /// An opaque sprite pixel, in front of the background or over a
    /// transparent background pixel.
    Sprite,
    /// Both layers transparent there: the backdrop colour at `$3F00`.
    Backdrop,
    /// Rendering was off: the backdrop colour, or the palette entry the VRAM
    /// address pointed at.
    RenderingOff,
}

/// The background tile under a pixel, as the PPU fetched it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct TileOrigin {
    /// The nametable byte's address, `$2000`–`$2FFF`.
    pub nametable_address: u16,
    /// The tile number read there.
    pub tile: u8,
    /// The attribute byte's address.
    pub attribute_address: u16,
    /// The attribute byte.
    pub attribute: u8,
    /// The background palette the attribute byte chose for this tile, 0–3.
    pub palette: u8,
    /// The tile's first pattern byte in the pattern tables, `$0000`–`$1FFF`.
    pub pattern_address: u16,
    /// The tile's 16 pattern bytes, as mapped when the pixel was drawn: 8
    /// bytes of bitplane 0, then 8 of bitplane 1.
    pub pattern: [u8; 16],
    /// The pixel's row within the tile, 0–7.
    pub row: u8,
    /// The pixel's column within the tile, 0–7.
    pub column: u8,
    /// The pixel's colour within the palette, 0–3; 0 is transparent.
    pub colour: u8,
}

/// The frontmost opaque sprite pixel at a pixel.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct SpriteOrigin {
    /// The sprite's number in OAM, 0–63.
    pub index: u8,
    /// Its OAM entry: Y, tile, attributes, X.
    pub entry: [u8; 4],
    /// The first pattern byte of the 8×8 tile drawn there: for 8×16
    /// sprites, the half that covers the pixel.
    pub pattern_address: u16,
    /// That tile's 16 pattern bytes, as mapped when its row was fetched.
    pub pattern: [u8; 16],
    /// The pixel's row within the tile's pattern, after any flip, 0–7.
    pub row: u8,
    /// The pixel's column within the tile's pattern, after any flip, 0–7.
    pub column: u8,
    /// The sprite palette, 0–3 (palettes 4–7 of the eight).
    pub palette: u8,
    /// The pixel's colour within the palette, 1–3.
    pub colour: u8,
    /// Whether the sprite sits behind opaque background pixels.
    pub behind_background: bool,
}

/// What decided one pixel's colour.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct PixelOrigin {
    /// The pixel's column, 0–255.
    pub x: u8,
    /// The pixel's row, 0–239.
    pub y: u8,
    /// The layer that won.
    pub source: PixelSource,
    /// The background tile there, unless the background was not drawn at
    /// that pixel (switched off, or hidden in the left 8 pixels).
    pub background: Option<TileOrigin>,
    /// The frontmost opaque sprite pixel there, if a sprite covered it,
    /// whether or not it won.
    pub sprite: Option<SpriteOrigin>,
    /// The palette RAM address the colour came from, `$3F00`–`$3F1F`.
    pub palette_address: u16,
    /// The colour index drawn, as it is in the frame.
    pub colour: u8,
    /// Palette RAM when the pixel was drawn.
    pub palette: [u8; 32],
}

/// The 16 bytes of the tile that starts at `address`, read with `peek`.
pub(super) fn tile_pattern(address: u16, peek: impl Fn(u16) -> u8) -> [u8; 16] {
    let mut pattern = [0; 16];
    for (byte, addr) in pattern.iter_mut().zip(address..) {
        *byte = peek(addr);
    }
    pattern
}
