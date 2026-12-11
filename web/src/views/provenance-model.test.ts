import { describe, expect, it } from "vitest";
import type { PixelOrigin, Rgb, TileOrigin } from "../emulator";
import {
  paletteIndex,
  patternPixel,
  plates,
  quadrant,
  tileCell,
  writerName,
} from "./provenance-model";

/** Colour index i is red i, so tests can read indices back from colours. */
const COLOURS: readonly Rgb[] = Array.from({ length: 64 }, (_, i): Rgb => [i, 0, 0]);

/** Tile 1 at column 5, row 2, row 3 of its pattern opaque at column 3 only. */
const TILE: TileOrigin = {
  nametableAddress: 0x2045,
  tile: 1,
  attributeAddress: 0x23c1,
  attribute: 0b0010_0000,
  palette: 2,
  patternAddress: 0x0010,
  pattern: [0, 0, 0, 0x10, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  row: 3,
  column: 3,
  colour: 1,
};

const PALETTE = Array.from({ length: 32 }, (_, i) => i + 0x20);

function origin(changes: Partial<PixelOrigin>): PixelOrigin {
  return {
    x: 43,
    y: 19,
    source: "background",
    background: TILE,
    sprite: undefined,
    paletteAddress: 0x3f09,
    colour: 0x29,
    palette: PALETTE,
    ...changes,
  };
}

/** A picture whose pixel at (x, y) has red x and green y. */
function picture(): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(256 * 240 * 4);
  for (let y = 0; y < 240; y++) {
    for (let x = 0; x < 256; x++) {
      rgba.set([x, y, 0, 255], (y * 256 + x) * 4);
    }
  }
  return rgba;
}

describe("provenance helpers", () => {
  it("mirrors the sprite palettes' colour 0 onto the background's", () => {
    expect(paletteIndex(0x3f10)).toBe(0x00);
    expect(paletteIndex(0x3f14)).toBe(0x04);
    expect(paletteIndex(0x3f15)).toBe(0x15);
    expect(paletteIndex(0x3f29)).toBe(0x09);
  });

  it("reads a pattern pixel from both bitplanes", () => {
    const pattern = [0x80, 0, 0, 0, 0, 0, 0, 0, 0x81, 0, 0, 0, 0, 0, 0, 0];
    expect([0, 1, 7].map((column) => patternPixel(pattern, 0, column))).toEqual([3, 0, 2]);
  });

  it("places a nametable address", () => {
    expect(tileCell(0x2045)).toEqual({ column: 5, row: 2, nametable: 0 });
    expect(tileCell(0x2fbf)).toEqual({ column: 31, row: 29, nametable: 3 });
    expect(quadrant(0x2045)).toBe(2);
    expect(quadrant(0x2066)).toBe(3);
  });
});

describe("plates", () => {
  it("lights the part of each layer that decided a background pixel", () => {
    const stack = plates(origin({}), picture(), COLOURS);
    expect(stack.map((plate) => plate.id)).toEqual([
      "frame",
      "sprites",
      "palette",
      "attributes",
      "nametable",
      "pattern",
    ]);
    const lit = (id: string) =>
      stack.find((plate) => plate.id === id)?.cells.filter((cell) => cell.lit) ?? [];

    // The frame's cells line up with the tile: the pixel is at its column 3, row 3.
    expect(lit("frame")).toEqual([{ x: 3, y: 3, size: 1, colour: [43, 19, 0], lit: true }]);
    expect(lit("palette").map((cell) => cell.colour)).toEqual([[0x29, 0, 0]]);
    expect(lit("attributes").map((cell) => [cell.x, cell.y, cell.label])).toEqual([[0, 4, "2"]]);
    expect(lit("nametable").map((cell) => cell.label)).toEqual(["01"]);
    expect(lit("pattern").map((cell) => cell.colour)).toEqual([[0x29, 0, 0]]);
    expect(stack.find((plate) => plate.id === "sprites")?.cells).toEqual([]);

    expect(stack.map((plate) => plate.decided)).toEqual([true, false, true, true, true, true]);
    expect(stack.map((plate) => plate.written)).toEqual([
      undefined,
      undefined,
      0x3f09,
      0x23c1,
      0x2045,
      0x0013,
    ]);
    expect(stack.map((plate) => plate.detail)).toEqual([
      "Pixel (43, 19) is $29, from the background.",
      "No sprite covers it.",
      "$3F09 holds $29: background palette 2, colour 1.",
      "$23C1 = %00100000: the bottom-left quarter uses palette 2.",
      "$2045 = tile $01, at column 5, row 2 of nametable 0.",
      "Tile $01 at $0010, row 3, column 3: colour 1.",
    ]);
  });

  it("credits a sprite in front, and says when the background hides one", () => {
    const sprite = {
      index: 4,
      entry: [15, 0x42, 0b01, 40],
      patternAddress: 0x0420,
      pattern: TILE.pattern,
      row: 3,
      column: 3,
      palette: 1,
      colour: 1,
      behindBackground: false,
    };
    const front = plates(
      origin({ source: "sprite", sprite, paletteAddress: 0x3f15, colour: 0x35 }),
      picture(),
      COLOURS,
    );
    expect(front.map((plate) => plate.decided)).toEqual([true, true, true, false, false, false]);
    expect(front[1]?.detail).toBe("Sprite 4, tile $42 at (40, 16): in front, so it wins.");
    expect(front[2]?.detail).toBe("$3F15 holds $35: sprite palette 1, colour 1.");
    expect(front[1]?.cells.filter((cell) => cell.lit).map((cell) => cell.colour)).toEqual([
      [0x35, 0, 0],
    ]);

    const behind = plates(
      origin({ sprite: { ...sprite, behindBackground: true } }),
      picture(),
      COLOURS,
    );
    expect(behind[1]?.detail).toBe(
      "Sprite 4, tile $42 at (40, 16): behind the background, which wins.",
    );
  });

  it("explains the backdrop and a hidden background", () => {
    const backdrop = plates(
      origin({ source: "backdrop", background: undefined, paletteAddress: 0x3f00, colour: 0x20 }),
      picture(),
      COLOURS,
    );
    expect(backdrop[0]?.detail).toBe("Pixel (43, 19) is $20, the backdrop: nothing opaque here.");
    expect(backdrop[2]?.detail).toBe("$3F00 holds $20: the backdrop colour.");
    expect(backdrop[3]?.detail).toBe("The background is not drawn here.");
    // Without a tile, the frame's cells line up with the 8-pixel grid.
    expect(backdrop[0]?.cells.find((cell) => cell.lit)).toMatchObject({ x: 3, y: 3 });
  });
});

describe("writerName", () => {
  it("names the code by label and line, or by address without debug information", () => {
    const place = { addr: 0xc123, romOffset: 0x4123 };
    const files = [{ name: "megablast.s", size: 1, hasLines: true }];
    expect(writerName(place, "display_title+4", { file: 0, line: 1641 }, files)).toBe(
      "display_title+4 · megablast.s:1641",
    );
    expect(writerName(place, undefined, undefined, [])).toBe("$C123");
  });
});
