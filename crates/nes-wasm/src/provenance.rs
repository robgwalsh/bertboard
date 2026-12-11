//! What decided a pixel's colour, as JavaScript reads it: copies of the core's
//! [`nes_core::ppu::PixelOrigin`] and its parts.

// wasm-bindgen generates the conversion from a JavaScript number beside the
// `PixelSource` enum, and that conversion compares floats exactly, as it must.
#![expect(
    clippy::float_cmp,
    reason = "wasm-bindgen's generated enum conversion compares the JavaScript number exactly"
)]

use nes_core::ppu;
use nes_trace::{Place, VramWriter};
use wasm_bindgen::prelude::wasm_bindgen;

/// Which layer gave a pixel its colour.
#[wasm_bindgen]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PixelSource {
    /// An opaque background pixel with no sprite in front of it.
    Background = 0,
    /// An opaque sprite pixel.
    Sprite = 1,
    /// Both layers transparent: the backdrop colour.
    Backdrop = 2,
    /// Rendering was off.
    RenderingOff = 3,
}

impl From<ppu::PixelSource> for PixelSource {
    fn from(source: ppu::PixelSource) -> Self {
        match source {
            ppu::PixelSource::Background => Self::Background,
            ppu::PixelSource::Sprite => Self::Sprite,
            ppu::PixelSource::Backdrop => Self::Backdrop,
            ppu::PixelSource::RenderingOff => Self::RenderingOff,
        }
    }
}

/// The background tile under a pixel; see [`ppu::TileOrigin`].
#[wasm_bindgen(getter_with_clone)]
#[derive(Debug, Clone)]
pub struct TileOrigin {
    /// The nametable byte's address.
    #[wasm_bindgen(js_name = nametableAddress)]
    pub nametable_address: u16,
    /// The tile number read there.
    pub tile: u8,
    /// The attribute byte's address.
    #[wasm_bindgen(js_name = attributeAddress)]
    pub attribute_address: u16,
    /// The attribute byte.
    pub attribute: u8,
    /// The background palette the attribute byte chose, 0–3.
    pub palette: u8,
    /// The tile's first pattern byte.
    #[wasm_bindgen(js_name = patternAddress)]
    pub pattern_address: u16,
    /// The tile's pattern: 8 bytes of bitplane 0, then 8 of bitplane 1.
    pub pattern: Vec<u8>,
    /// The pixel's row within the tile, 0–7.
    pub row: u8,
    /// The pixel's column within the tile, 0–7.
    pub column: u8,
    /// The pixel's colour within the palette, 0–3.
    pub colour: u8,
}

impl From<ppu::TileOrigin> for TileOrigin {
    fn from(tile: ppu::TileOrigin) -> Self {
        Self {
            nametable_address: tile.nametable_address,
            tile: tile.tile,
            attribute_address: tile.attribute_address,
            attribute: tile.attribute,
            palette: tile.palette,
            pattern_address: tile.pattern_address,
            pattern: tile.pattern.to_vec(),
            row: tile.row,
            column: tile.column,
            colour: tile.colour,
        }
    }
}

/// The frontmost opaque sprite pixel at a pixel; see [`ppu::SpriteOrigin`].
#[wasm_bindgen(getter_with_clone)]
#[derive(Debug, Clone)]
pub struct SpriteOrigin {
    /// The sprite's number in OAM, 0–63.
    pub index: u8,
    /// Its OAM entry: Y, tile, attributes, X.
    pub entry: Vec<u8>,
    /// The first pattern byte of the 8×8 tile drawn there.
    #[wasm_bindgen(js_name = patternAddress)]
    pub pattern_address: u16,
    /// That tile's pattern: 8 bytes of bitplane 0, then 8 of bitplane 1.
    pub pattern: Vec<u8>,
    /// The pixel's row within the pattern, after any flip.
    pub row: u8,
    /// The pixel's column within the pattern, after any flip.
    pub column: u8,
    /// The sprite palette, 0–3.
    pub palette: u8,
    /// The pixel's colour within the palette, 1–3.
    pub colour: u8,
    /// Whether the sprite sits behind opaque background pixels.
    #[wasm_bindgen(js_name = behindBackground)]
    pub behind_background: bool,
}

impl From<ppu::SpriteOrigin> for SpriteOrigin {
    fn from(sprite: ppu::SpriteOrigin) -> Self {
        Self {
            index: sprite.index,
            entry: sprite.entry.to_vec(),
            pattern_address: sprite.pattern_address,
            pattern: sprite.pattern.to_vec(),
            row: sprite.row,
            column: sprite.column,
            palette: sprite.palette,
            colour: sprite.colour,
            behind_background: sprite.behind_background,
        }
    }
}

/// What decided one pixel's colour; see [`ppu::PixelOrigin`].
#[wasm_bindgen(getter_with_clone)]
#[derive(Debug, Clone)]
pub struct PixelOrigin {
    /// The pixel's column, 0–255.
    pub x: u8,
    /// The pixel's row, 0–239.
    pub y: u8,
    /// The layer that won.
    pub source: PixelSource,
    /// The background tile there, if the background was drawn there.
    pub background: Option<TileOrigin>,
    /// The frontmost opaque sprite pixel there, if any, whether or not it won.
    pub sprite: Option<SpriteOrigin>,
    /// The palette RAM address the colour came from.
    #[wasm_bindgen(js_name = paletteAddress)]
    pub palette_address: u16,
    /// The colour index drawn.
    pub colour: u8,
    /// Palette RAM when the pixel was drawn: 32 bytes.
    pub palette: Vec<u8>,
}

impl From<ppu::PixelOrigin> for PixelOrigin {
    fn from(origin: ppu::PixelOrigin) -> Self {
        Self {
            x: origin.x,
            y: origin.y,
            source: origin.source.into(),
            background: origin.background.map(Into::into),
            sprite: origin.sprite.map(Into::into),
            palette_address: origin.palette_address,
            colour: origin.colour,
            palette: origin.palette.to_vec(),
        }
    }
}

/// Where an instruction was fetched from, as the web app names code: its
/// CPU address and, in program ROM, its offset there.
#[wasm_bindgen]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CodePlace {
    /// The opcode's CPU address.
    pub addr: u16,
    /// Its offset into program ROM, if it was fetched from there.
    #[wasm_bindgen(js_name = romOffset)]
    pub rom_offset: Option<u32>,
}

impl From<VramWriter> for CodePlace {
    fn from(writer: VramWriter) -> Self {
        Self {
            addr: writer.addr,
            rom_offset: match writer.place {
                Place::Rom(offset) => Some(offset),
                Place::Cpu(_) => None,
            },
        }
    }
}
