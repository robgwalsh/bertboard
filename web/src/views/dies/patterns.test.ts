import { describe, expect, it } from "vitest";
import type { Rgb } from "../../emulator";
import {
  SPRITE_GUTTER,
  SPRITE_PATTERN_BYTES,
  attributePalette,
  drawPatternTable,
  drawSprites,
  paletteColours,
  patternPixel,
  spriteAt,
  spriteSheetSize,
} from "./patterns";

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

  describe("OAM's sprites", () => {
    const rgb: Rgb[] = Array.from({ length: 64 }, (_, index): Rgb => [index, 0, 0]);
    // Sprite palette 1 is RAM $15–$17, which hold colours 22, 23 and 24.
    const ram = Uint8Array.from({ length: 32 }, (_, index) => index + 1);
    const ground: Rgb = [0, 99, 0];
    const look = { tile: 1, palette: 1, flipX: false, flipY: false, hidden: false };
    // Each sprite's rows as the PPU drew them: the ½ sign's row 0 as the
    // first row of sprites 0 and 1, and as the ninth (the lower tile's
    // first) of sprite 2.
    const drawn = new Uint8Array(64 * SPRITE_PATTERN_BYTES);
    drawn.set([0x41, 0x01], 0);
    drawn.set([0x41, 0x01], SPRITE_PATTERN_BYTES);
    drawn.set([0x41, 0x01], 2 * SPRITE_PATTERN_BYTES + 16);
    const third = drawn.subarray(2 * SPRITE_PATTERN_BYTES);
    const pixel = (rgba: Uint8ClampedArray, width: number, x: number, y: number) =>
      Array.from(rgba.subarray((y * width + x) * 4, (y * width + x) * 4 + 4));

    it("draws each sprite's tile in its palette, colour 0 as the ground, the gutters clear", () => {
      const { width } = spriteSheetSize(false);
      const rgba = drawSprites([look, look], drawn, ram, rgb, false, ground);
      expect(pixel(rgba, width, 7, 0), "colour 3").toEqual([24, 0, 0, 255]);
      expect(pixel(rgba, width, 1, 0), "colour 1").toEqual([22, 0, 0, 255]);
      expect(pixel(rgba, width, 0, 0), "colour 0").toEqual([0, 99, 0, 255]);
      expect(pixel(rgba, width, 8, 0), "a gutter").toEqual([0, 0, 0, 0]);
      expect(pixel(rgba, width, 8 + SPRITE_GUTTER + 7, 0), "the second").toEqual([24, 0, 0, 255]);
    });

    it("mirrors and turns sprites over, and draws those parked off the picture faint", () => {
      const { width } = spriteSheetSize(false);
      const sheet = [{ ...look, flipX: true, flipY: true, hidden: true }];
      const rgba = drawSprites(sheet, drawn, ram, rgb, false, ground);
      expect(pixel(rgba, width, 0, 7)).toEqual([24, 0, 0, 70]);
      expect(pixel(rgba, width, 6, 7)).toEqual([22, 0, 0, 70]);
    });

    it("draws an 8 × 16 sprite's sixteen rows, the pair upside down swapped", () => {
      const { width, height } = spriteSheetSize(true);
      expect(height).toBe(8 * 16 + 7 * SPRITE_GUTTER);
      const upright = drawSprites([look], third, ram, rgb, true, ground);
      expect(pixel(upright, width, 7, 8)).toEqual([24, 0, 0, 255]);
      const over = drawSprites([{ ...look, flipY: true }], third, ram, rgb, true, ground);
      expect(pixel(over, width, 7, 7)).toEqual([24, 0, 0, 255]);
    });

    it("finds the sprite under a pixel, and none in the gutters", () => {
      expect(spriteAt(0, 0, false)).toBe(0);
      expect(spriteAt(8 + SPRITE_GUTTER, 8 + SPRITE_GUTTER, false)).toBe(9);
      expect(spriteAt(8, 0, false)).toBeUndefined();
      expect(spriteAt(0, 12, true)).toBe(0);
      expect(spriteAt(0, 16, true)).toBeUndefined();
    });
  });
});
