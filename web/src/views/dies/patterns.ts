/**
 * Pictures of the PPU's memory: the pattern tables as tiles, the
 * nametables as the PPU would draw them, and OAM's sprites, each as RGBA
 * for a canvas.
 *
 * - https://www.nesdev.org/wiki/PPU_pattern_tables
 * - https://www.nesdev.org/wiki/PPU_OAM
 * - https://www.nesdev.org/wiki/PPU_nametables
 * - https://www.nesdev.org/wiki/PPU_attribute_tables
 */

import type { Rgb } from "../../emulator";

/** Pixels across and down one pattern table: 16 × 16 tiles. */
export const TABLE_SIZE = 128;
/** One nametable's picture. */
export const SCREEN_WIDTH = 256;
export const SCREEN_HEIGHT = 240;

/** The colour within its palette, 0–3, of pixel (`x`, `y`) of tile `tile` in table `table` (0 or 1). */
export function patternPixel(
  patterns: Uint8Array,
  table: number,
  tile: number,
  x: number,
  y: number,
): number {
  const base = table * 0x1000 + tile * 16 + y;
  const low = patterns[base] ?? 0;
  const high = patterns[base + 8] ?? 0;
  const shift = 7 - x;
  return ((low >> shift) & 1) | (((high >> shift) & 1) << 1);
}

function put(rgba: Uint8ClampedArray, offset: number, colour: Rgb, alpha = 255): void {
  rgba[offset] = colour[0];
  rgba[offset + 1] = colour[1];
  rgba[offset + 2] = colour[2];
  rgba[offset + 3] = alpha;
}

/** Pattern table `table` as a 128 × 128 RGBA picture, its colours 0–3 drawn as `colours`. */
export function drawPatternTable(
  patterns: Uint8Array,
  table: number,
  colours: readonly Rgb[],
): Uint8ClampedArray<ArrayBuffer> {
  const rgba = new Uint8ClampedArray(TABLE_SIZE * TABLE_SIZE * 4);
  for (let y = 0; y < TABLE_SIZE; y++) {
    for (let x = 0; x < TABLE_SIZE; x++) {
      const tile = (y >> 3) * 16 + (x >> 3);
      const colour = patternPixel(patterns, table, tile, x & 7, y & 7);
      put(rgba, (y * TABLE_SIZE + x) * 4, colours[colour] ?? [0, 0, 0]);
    }
  }
  return rgba;
}

/** The four colours of palette `index` (0–3 background, 4–7 sprites), as `palette` RAM picks them from `rgb`. */
export function paletteColours(
  paletteRam: Uint8Array,
  index: number,
  rgb: readonly Rgb[],
): readonly Rgb[] {
  return [0, 1, 2, 3].map((entry) => {
    // Entry 0 of every palette is the backdrop colour.
    const colour = entry === 0 ? (paletteRam[0] ?? 0) : (paletteRam[index * 4 + entry] ?? 0);
    return rgb[colour & 0x3f] ?? [0, 0, 0];
  });
}

/** Which background palette, 0–3, the attribute table gives the tile at column `column`, row `row`. */
export function attributePalette(nametable: Uint8Array, column: number, row: number): number {
  const attribute = nametable[0x3c0 + (row >> 2) * 8 + (column >> 2)] ?? 0;
  const shift = ((row & 2) << 1) | (column & 2);
  return (attribute >> shift) & 3;
}

/**
 * Nametable `index` (0–3, `$2000`–`$2C00`) of the 4 KiB `nametables` as
 * the PPU would draw it with background tiles from table `table`: a
 * 256 × 240 RGBA picture.
 */
export function drawNametable(
  nametables: Uint8Array,
  index: number,
  patterns: Uint8Array,
  table: number,
  paletteRam: Uint8Array,
  rgb: readonly Rgb[],
): Uint8ClampedArray<ArrayBuffer> {
  const nametable = nametables.subarray(index * 0x400, index * 0x400 + 0x400);
  const palettes = [0, 1, 2, 3].map((palette) => paletteColours(paletteRam, palette, rgb));
  const rgba = new Uint8ClampedArray(SCREEN_WIDTH * SCREEN_HEIGHT * 4);
  for (let row = 0; row < 30; row++) {
    for (let column = 0; column < 32; column++) {
      const tile = nametable[row * 32 + column] ?? 0;
      const colours = palettes[attributePalette(nametable, column, row)] ?? [];
      for (let y = 0; y < 8; y++) {
        for (let x = 0; x < 8; x++) {
          const colour = patternPixel(patterns, table, tile, x, y);
          const offset = ((row * 8 + y) * SCREEN_WIDTH + column * 8 + x) * 4;
          put(rgba, offset, colours[colour] ?? [0, 0, 0]);
        }
      }
    }
  }
  return rgba;
}

/** All four nametables as one 512 × 480 RGBA picture: `$2000` top left, `$2C00` bottom right. */
export function drawNametables(
  nametables: Uint8Array,
  patterns: Uint8Array,
  table: number,
  paletteRam: Uint8Array,
  rgb: readonly Rgb[],
): Uint8ClampedArray<ArrayBuffer> {
  const width = SCREEN_WIDTH * 2;
  const rgba = new Uint8ClampedArray(width * SCREEN_HEIGHT * 2 * 4);
  for (let index = 0; index < 4; index++) {
    const screen = drawNametable(nametables, index, patterns, table, paletteRam, rgb);
    const left = (index & 1) * SCREEN_WIDTH;
    const top = (index >> 1) * SCREEN_HEIGHT;
    for (let y = 0; y < SCREEN_HEIGHT; y++) {
      const from = y * SCREEN_WIDTH * 4;
      rgba.set(screen.subarray(from, from + SCREEN_WIDTH * 4), ((top + y) * width + left) * 4);
    }
  }
  return rgba;
}

/** What `drawSprites` needs of a sprite: its tile, palette and flips, and whether it is parked off the picture. */
export interface SpriteLook {
  readonly tile: number;
  readonly palette: number;
  readonly flipX: boolean;
  readonly flipY: boolean;
  readonly hidden: boolean;
}

/** Pixels between two sprites' cells in `drawSprites`' picture. */
export const SPRITE_GUTTER = 2;
/** Sprites to a row of `drawSprites`' picture, and rows of them. */
const SHEET_SIDE = 8;
/** How opaque the sprites parked below the picture are drawn, of 255. */
const FAINT = 70;

/** The size of `drawSprites`' picture: 8 × 8 sprites, or 8 × 16 (`tall`). */
export function spriteSheetSize(tall: boolean): {
  readonly width: number;
  readonly height: number;
} {
  const span = (cell: number) => SHEET_SIDE * cell + (SHEET_SIDE - 1) * SPRITE_GUTTER;
  return { width: span(8), height: span(tall ? 16 : 8) };
}

/** Which sprite's cell pixel (`x`, `y`) of `drawSprites`' picture is in, or undefined for the gutters. */
export function spriteAt(x: number, y: number, tall: boolean): number | undefined {
  const across = Math.floor(x / (8 + SPRITE_GUTTER));
  const down = Math.floor(y / ((tall ? 16 : 8) + SPRITE_GUTTER));
  const inCell =
    x % (8 + SPRITE_GUTTER) < 8 && y % ((tall ? 16 : 8) + SPRITE_GUTTER) < (tall ? 16 : 8);
  return inCell && across < SHEET_SIDE && down < SHEET_SIDE
    ? down * SHEET_SIDE + across
    : undefined;
}

/** Bytes of each sprite's pattern in the chips' `spritePatterns`: two bitplanes for each of 16 rows. */
export const SPRITE_PATTERN_BYTES = 32;

/**
 * OAM's sprites in rows of eight, in OAM's order, each as the PPU drew it:
 * its rows from `spritePatterns` (the chips' own, what the PPU fetched for
 * it this frame, which a bank switched partway down the frame cannot
 * change), flipped as its attributes say, in its sprite palette, its colour
 * 0 (which is clear) drawn as `ground`; 8 × 16 sprites (`tall`) are two
 * tiles, upside down swapping them. Sprites parked below the picture are
 * drawn faint, and the gutters between the cells are left clear.
 */
export function drawSprites(
  sprites: readonly SpriteLook[],
  spritePatterns: Uint8Array,
  paletteRam: Uint8Array,
  rgb: readonly Rgb[],
  tall: boolean,
  ground: Rgb,
): Uint8ClampedArray<ArrayBuffer> {
  const { width, height } = spriteSheetSize(tall);
  const rows = tall ? 16 : 8;
  const rgba = new Uint8ClampedArray(width * height * 4);
  sprites.slice(0, SHEET_SIDE * SHEET_SIDE).forEach((sprite, index) => {
    const colours = paletteColours(paletteRam, 4 + sprite.palette, rgb);
    const left = (index % SHEET_SIDE) * (8 + SPRITE_GUTTER);
    const top = Math.floor(index / SHEET_SIDE) * (rows + SPRITE_GUTTER);
    const alpha = sprite.hidden ? FAINT : 255;
    for (let y = 0; y < rows; y++) {
      const row = sprite.flipY ? rows - 1 - y : y;
      const at = index * SPRITE_PATTERN_BYTES + row * 2;
      const low = spritePatterns[at] ?? 0;
      const high = spritePatterns[at + 1] ?? 0;
      for (let x = 0; x < 8; x++) {
        const shift = sprite.flipX ? x : 7 - x;
        const colour = ((low >> shift) & 1) | (((high >> shift) & 1) << 1);
        const offset = ((top + y) * width + left + x) * 4;
        put(rgba, offset, colour === 0 ? ground : (colours[colour] ?? ground), alpha);
      }
    }
  });
  return rgba;
}
