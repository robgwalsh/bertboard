/**
 * Pixel Provenance (view 08 of the concept canvas): one pixel's colour pulled
 * apart into the layers that decided it, as a stack of plates from the
 * picture down to the pattern table, each with the part that mattered lit.
 * The PPU recorded what it did for that pixel (`Session.explainPixel`); this
 * module turns that into plates and words.
 *
 * Every plate is a grid of 8×8 units, like a tile, so a needle can run
 * straight through the lit cell of each.
 */
import type { PixelOrigin, Rgb, SourceFile, SourceLocation } from "../emulator";
import type { Place } from "../trace/events";
import { hex } from "./terminal-model";

export type PlateId = "frame" | "sprites" | "palette" | "attributes" | "nametable" | "pattern";

/** A square on a plate, in plate units (0–8). */
export interface Cell {
  readonly x: number;
  readonly y: number;
  readonly size: number;
  /** Undefined for a transparent cell. */
  readonly colour: Rgb | undefined;
  /** Whether the needle runs through it: the part of the layer that decided the pixel. */
  readonly lit: boolean;
  /** Text drawn in the cell, such as a tile number. */
  readonly label?: string;
}

export interface Plate {
  readonly id: PlateId;
  readonly title: string;
  /** What this layer contributed, in a line. */
  readonly detail: string;
  /** Whether this layer decided the colour, as opposed to being covered or hidden. */
  readonly decided: boolean;
  readonly cells: readonly Cell[];
  /** The PPU address of the byte that mattered, whose writer is worth naming. */
  readonly written: number | undefined;
}

/** The units across (and down) a plate. */
export const PLATE_UNITS = 8;

const QUADRANTS = ["top-left", "top-right", "bottom-left", "bottom-right"] as const;

/** Where a palette address lands in the 32 bytes of palette RAM (sprite colour 0 mirrors the background's). */
export function paletteIndex(address: number): number {
  const index = address & 0x1f;
  return (index & 0x13) === 0x10 ? index & 0x0f : index;
}

/** The colour, 0–3, of the pixel at `row` and `column` of a tile's 16 pattern bytes. */
export function patternPixel(pattern: readonly number[], row: number, column: number): number {
  const mask = 0x80 >> column;
  const low = ((pattern[row] ?? 0) & mask) === 0 ? 0 : 1;
  const high = ((pattern[row + 8] ?? 0) & mask) === 0 ? 0 : 2;
  return low | high;
}

/** A nametable address's tile column and row (0–31, 0–29), and which of the four nametables it is in. */
export function tileCell(nametableAddress: number): {
  column: number;
  row: number;
  nametable: number;
} {
  return {
    column: nametableAddress & 0x1f,
    row: (nametableAddress >> 5) & 0x1f,
    nametable: (nametableAddress >> 10) & 0x03,
  };
}

/** Which quadrant of its attribute byte's 32×32-pixel area a tile is in, 0–3, left to right, top to bottom. */
export function quadrant(nametableAddress: number): number {
  const { column, row } = tileCell(nametableAddress);
  return ((row >> 1) & 1) * 2 + ((column >> 1) & 1);
}

/** The 8×8 cells of a tile's pattern, each coloured by `colourOf` its colour, 0–3, with the cell at `lit` lit. */
function patternCells(
  pattern: readonly number[],
  lit: { row: number; column: number },
  colourOf: (colour: number) => Rgb | undefined,
): Cell[] {
  return Array.from({ length: PLATE_UNITS * PLATE_UNITS }, (_, index) => {
    const row = Math.floor(index / PLATE_UNITS);
    const column = index % PLATE_UNITS;
    return {
      x: column,
      y: row,
      size: 1,
      colour: colourOf(patternPixel(pattern, row, column)),
      lit: row === lit.row && column === lit.column,
    };
  });
}

/**
 * The plates for `origin`, top to bottom: the picture, sprites, palette,
 * attributes, nametable and pattern. `picture` is the frame's RGBA (256
 * wide), and `colours` the 64 colour indices' RGB.
 */
export function plates(
  origin: PixelOrigin,
  picture: Uint8ClampedArray,
  colours: readonly Rgb[],
): Plate[] {
  const { background, sprite, source } = origin;
  const entry = (address: number): Rgb | undefined =>
    colours[(origin.palette[paletteIndex(address)] ?? 0) & 0x3f];

  // The picture around the pixel, lined up with its background tile.
  const left = origin.x - (background?.column ?? origin.x % PLATE_UNITS);
  const top = origin.y - (background?.row ?? origin.y % PLATE_UNITS);
  const frameCells = Array.from({ length: PLATE_UNITS * PLATE_UNITS }, (_, index): Cell => {
    const x = left + (index % PLATE_UNITS);
    const y = top + Math.floor(index / PLATE_UNITS);
    const offset = (y * 256 + x) * 4;
    const inside = x >= 0 && x < 256 && y >= 0 && y < 240;
    return {
      x: index % PLATE_UNITS,
      y: Math.floor(index / PLATE_UNITS),
      size: 1,
      colour: inside
        ? [picture[offset] ?? 0, picture[offset + 1] ?? 0, picture[offset + 2] ?? 0]
        : undefined,
      lit: x === origin.x && y === origin.y,
    };
  });
  const decidedBy = {
    background: "from the background",
    sprite: `from sprite ${String(sprite?.index ?? 0)}`,
    backdrop: "the backdrop: nothing opaque here",
    "rendering-off": "rendering is off: the backdrop",
  }[source];

  const spriteDetail =
    sprite === undefined
      ? "No sprite covers it."
      : `Sprite ${String(sprite.index)}, tile $${hex(sprite.entry[1] ?? 0, 2)} at (${String(sprite.entry[3] ?? 0)}, ${String((sprite.entry[0] ?? 0) + 1)}): ${
          source === "sprite" ? "in front, so it wins" : "behind the background, which wins"
        }.`;

  // The palette the colour was taken from, its entry lit.
  const group = (origin.paletteAddress & 0x1f) >> 2;
  const paletteCells = [0, 1, 2, 3].map((colour): Cell => ({
    x: colour * 2,
    y: 3,
    size: 2,
    colour: entry(0x3f00 | (group * 4 + colour)),
    lit: colour === (origin.paletteAddress & 0x03),
  }));
  const paletteName =
    origin.paletteAddress === 0x3f00 || paletteIndex(origin.paletteAddress) === 0
      ? "the backdrop colour"
      : `${group < 4 ? "background" : "sprite"} palette ${String(group % 4)}, colour ${String(origin.paletteAddress & 0x03)}`;

  const hidden = "The background is not drawn here.";
  const backgroundDecided = background !== undefined && source !== "sprite";
  const attributeCells =
    background === undefined
      ? []
      : [0, 1, 2, 3].map((corner): Cell => {
          const palette = (background.attribute >> ((corner >> 1) * 4 + (corner & 1) * 2)) & 0x03;
          return {
            x: (corner & 1) * 4,
            y: (corner >> 1) * 4,
            size: 4,
            colour: entry(0x3f00 | (palette * 4 + 1)),
            lit: corner === quadrant(background.nametableAddress),
            label: String(palette),
          };
        });
  const cell = background === undefined ? undefined : tileCell(background.nametableAddress);

  return [
    {
      id: "frame",
      title: "Frame",
      detail: `Pixel (${String(origin.x)}, ${String(origin.y)}) is $${hex(origin.colour, 2)}, ${decidedBy}.`,
      decided: true,
      cells: frameCells,
      written: undefined,
    },
    {
      id: "sprites",
      title: "Sprites · OAM",
      detail: spriteDetail,
      decided: source === "sprite",
      cells:
        sprite === undefined
          ? []
          : patternCells(sprite.pattern, sprite, (colour) =>
              colour === 0 ? undefined : entry(0x3f10 | (sprite.palette * 4 + colour)),
            ),
      written: undefined,
    },
    {
      id: "palette",
      title: "Palette",
      detail: `$${hex(origin.paletteAddress, 4)} holds $${hex(origin.colour, 2)}: ${paletteName}.`,
      decided: true,
      cells: paletteCells,
      written: origin.paletteAddress,
    },
    {
      id: "attributes",
      title: "Attributes",
      detail:
        background === undefined
          ? hidden
          : `$${hex(background.attributeAddress, 4)} = %${background.attribute.toString(2).padStart(8, "0")}: the ${QUADRANTS[quadrant(background.nametableAddress)] ?? ""} quarter uses palette ${String(background.palette)}.`,
      decided: backgroundDecided,
      cells: attributeCells,
      written: background?.attributeAddress,
    },
    {
      id: "nametable",
      title: "Nametable",
      detail:
        background === undefined || cell === undefined
          ? hidden
          : `$${hex(background.nametableAddress, 4)} = tile $${hex(background.tile, 2)}, at column ${String(cell.column)}, row ${String(cell.row)} of nametable ${String(cell.nametable)}.`,
      decided: backgroundDecided,
      cells:
        background === undefined || cell === undefined
          ? []
          : [
              {
                x: (cell.column & 3) * 2,
                y: (cell.row & 3) * 2,
                size: 2,
                colour: undefined,
                lit: true,
                label: hex(background.tile, 2),
              },
            ],
      written: background?.nametableAddress,
    },
    {
      id: "pattern",
      title: "Pattern · CHR",
      detail:
        background === undefined
          ? hidden
          : `Tile $${hex(background.tile, 2)} at $${hex(background.patternAddress, 4)}, row ${String(background.row)}, column ${String(background.column)}: colour ${String(background.colour)}${background.colour === 0 ? ", transparent" : ""}.`,
      decided: backgroundDecided,
      cells:
        background === undefined
          ? []
          : patternCells(background.pattern, background, (colour) =>
              colour === 0 ? undefined : entry(0x3f00 | (background.palette * 4 + colour)),
            ),
      written: background === undefined ? undefined : background.patternAddress + background.row,
    },
  ];
}

/**
 * The code that wrote a byte, as the plates name it: its label and source
 * line when the program came with debug information, else its address.
 */
export function writerName(
  place: Place,
  label: string | undefined,
  location: SourceLocation | undefined,
  files: readonly SourceFile[],
): string {
  const file = location === undefined ? undefined : files[location.file];
  const line =
    file === undefined || location === undefined
      ? undefined
      : `${file.name}:${String(location.line)}`;
  return [label ?? `$${hex(place.addr, 4)}`, line].filter((part) => part !== undefined).join(" · ");
}
