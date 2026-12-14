import { describe, expect, it } from "vitest";
import { PALETTE } from "./palette";
import { clipped, fromRgba, paletteShare, toRgba, union } from "./picture";

/** The bytes of pixels given as red, green, blue. */
function bytes(...pixels: (readonly [number, number, number])[]): Uint8ClampedArray {
  return new Uint8ClampedArray(pixels.flatMap(([red, green, blue]) => [red, green, blue, 255]));
}

const [none, bare, copper, metal] = PALETTE.map((colour) => colour.rgb) as [
  readonly [number, number, number],
  readonly [number, number, number],
  readonly [number, number, number],
  readonly [number, number, number],
];

describe("a picture of palette indices", () => {
  it("reads each pixel's colour as its index", () => {
    const { picture, inexact } = fromRgba(bytes(none, bare, copper, metal, copper, copper), 3, 2);
    expect([...picture.pixels]).toEqual([0, 1, 2, 3, 2, 2]);
    expect(inexact).toBe(0);
  });

  it("gives a blended pixel the nearest colour, and counts it", () => {
    const soft: readonly [number, number, number] = [copper[0] + 3, copper[1] - 2, copper[2]];
    const { picture, inexact } = fromRgba(bytes(bare, soft, soft, bare), 4, 1);
    expect([...picture.pixels]).toEqual([1, 2, 2, 1]);
    expect(inexact).toBe(2);
  });

  it("writes a rectangle back in the palette's colours exactly, opaque", () => {
    const { picture } = fromRgba(bytes(none, bare, copper, metal), 2, 2);
    expect([...toRgba(picture, { x: 1, y: 0, width: 1, height: 2 })]).toEqual([
      ...bare,
      255,
      ...metal,
      255,
    ]);
    const whole = { x: 0, y: 0, width: 2, height: 2 };
    expect([...fromRgba(toRgba(picture, whole), 2, 2).picture.pixels]).toEqual([0, 1, 2, 3]);
  });

  it("tells a reading from a photograph by the share of palette colours", () => {
    expect(paletteShare(bytes(bare, copper, metal, none))).toBe(1);
    expect(paletteShare(bytes(bare, [12, 99, 40], [200, 180, 90], [1, 2, 3]))).toBe(0.25);
    expect(paletteShare(new Uint8ClampedArray(0))).toBe(0);
  });

  it("clips a rectangle to the picture and joins two", () => {
    const { picture } = fromRgba(bytes(none, bare, copper, metal), 2, 2);
    expect(clipped(picture, { x: -3, y: 1, width: 4, height: 9 })).toEqual({
      x: 0,
      y: 1,
      width: 1,
      height: 1,
    });
    expect(clipped(picture, { x: 2, y: 0, width: 4, height: 4 })).toBeUndefined();
    const a = { x: 2, y: 3, width: 2, height: 2 };
    expect(union(a, { x: 0, y: 4, width: 1, height: 5 })).toEqual({
      x: 0,
      y: 3,
      width: 4,
      height: 6,
    });
    expect(union(undefined, a)).toBe(a);
    expect(union(a, undefined)).toBe(a);
  });
});
