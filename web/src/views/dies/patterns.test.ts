import { describe, expect, it } from "vitest";
import type { Rgb } from "../../emulator";
import { attributePalette, drawPatternTable, paletteColours, patternPixel } from "./patterns";

describe("pattern and nametable pictures", () => {
  // The wiki's example tile, a ½ sign: row 0 is %01000001 in plane 0 and %00000001 in plane 1.
  const patterns = new Uint8Array(0x2000);
  patterns.set([0x41, 0, 0, 0, 0, 0, 0, 0, 0x01, 0, 0, 0, 0, 0, 0, 0], 0x1010);

  it("reads a pixel's colour from its two bitplanes", () => {
    expect(patternPixel(patterns, 1, 1, 1, 0)).toBe(1);
    expect(patternPixel(patterns, 1, 1, 7, 0)).toBe(3);
    expect(patternPixel(patterns, 1, 1, 0, 0)).toBe(0);
    expect(patternPixel(patterns, 0, 1, 7, 0)).toBe(0);
  });

  it("draws a table in the colours given", () => {
    const colours: Rgb[] = [
      [0, 0, 0],
      [10, 0, 0],
      [20, 0, 0],
      [30, 0, 0],
    ];
    const rgba = drawPatternTable(patterns, 1, colours);
    expect(Array.from(rgba.subarray((8 + 7) * 4, (8 + 7) * 4 + 4))).toEqual([30, 0, 0, 255]);
  });

  it("takes colour 0 of every palette from the backdrop", () => {
    const rgb: Rgb[] = Array.from({ length: 64 }, (_, index): Rgb => [index, 0, 0]);
    const ram = Uint8Array.from({ length: 32 }, (_, index) => index + 1);
    expect(paletteColours(ram, 2, rgb).map(([red]) => red)).toEqual([1, 10, 11, 12]);
  });

  it("picks each 16 × 16 area's palette from its attribute byte", () => {
    const nametable = new Uint8Array(0x400);
    nametable[0x3c0] = 0b11_10_01_00;
    expect(attributePalette(nametable, 0, 0)).toBe(0);
    expect(attributePalette(nametable, 2, 0)).toBe(1);
    expect(attributePalette(nametable, 0, 2)).toBe(2);
    expect(attributePalette(nametable, 3, 3)).toBe(3);
  });
});
