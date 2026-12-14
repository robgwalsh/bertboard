/**
 * A reading as the Board Paint tool holds it: a palette index for every
 * pixel, read from and written back to the picture's red, green, blue and
 * alpha bytes.
 */

import { PALETTE } from "./palette";

/** A picture of palette indices, row by row. */
export interface Picture {
  readonly width: number;
  readonly height: number;
  readonly pixels: Uint8Array;
}

/** A point of a picture, in whole pixels. */
export interface Point {
  readonly x: number;
  readonly y: number;
}

/** A rectangle of a picture, in whole pixels. */
export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** The smallest rectangle holding both; either may be missing. */
export function union(a: Rect | undefined, b: Rect | undefined): Rect | undefined {
  if (a === undefined || b === undefined) {
    return a ?? b;
  }
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  };
}

/** The palette index nearest a colour, and whether it is that colour exactly. */
function nearest(red: number, green: number, blue: number): { index: number; exact: boolean } {
  let index = 0;
  let least = Infinity;
  PALETTE.forEach((colour, each) => {
    const far =
      Math.abs(colour.rgb[0] - red) +
      Math.abs(colour.rgb[1] - green) +
      Math.abs(colour.rgb[2] - blue);
    if (far < least) {
      least = far;
      index = each;
    }
  });
  return { index, exact: least === 0 };
}

/**
 * A picture from its bytes, four to a pixel. A pixel that is not one of the
 * palette's colours, as a soft brush leaves, takes the nearest; `inexact`
 * counts them.
 */
export function fromRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): { picture: Picture; inexact: number } {
  const pixels = new Uint8Array(width * height);
  let inexact = 0;
  // Runs of one colour are long: the last answer is nearly always the next.
  let last = -1;
  let lastIndex = 0;
  for (let offset = 0; offset < pixels.length; offset += 1) {
    const at = offset * 4;
    const red = rgba[at] ?? 0;
    const green = rgba[at + 1] ?? 0;
    const blue = rgba[at + 2] ?? 0;
    const key = (red << 16) | (green << 8) | blue;
    if (key !== last) {
      const found = nearest(red, green, blue);
      if (!found.exact) {
        inexact += 1;
        pixels[offset] = found.index;
        continue;
      }
      last = key;
      lastIndex = found.index;
    }
    pixels[offset] = lastIndex;
  }
  return { picture: { width, height, pixels }, inexact };
}

/** The share of a picture's pixels, given as bytes, that are exactly one of the palette's colours. */
export function paletteShare(rgba: Uint8ClampedArray): number {
  const count = Math.floor(rgba.length / 4);
  if (count === 0) {
    return 0;
  }
  let exact = 0;
  for (let at = 0; at < count * 4; at += 4) {
    if (nearest(rgba[at] ?? 0, rgba[at + 1] ?? 0, rgba[at + 2] ?? 0).exact) {
      exact += 1;
    }
  }
  return exact / count;
}

/** The part of `rect` that is inside the picture, if any is. */
export function clipped(picture: Picture, rect: Rect): Rect | undefined {
  const x = Math.max(0, rect.x);
  const y = Math.max(0, rect.y);
  const right = Math.min(picture.width, rect.x + rect.width);
  const bottom = Math.min(picture.height, rect.y + rect.height);
  return right > x && bottom > y ? { x, y, width: right - x, height: bottom - y } : undefined;
}

/** The bytes of a rectangle of the picture, which must lie inside it: four to a pixel, opaque. */
export function toRgba(picture: Picture, rect: Rect): Uint8ClampedArray<ArrayBuffer> {
  const rgba = new Uint8ClampedArray(rect.width * rect.height * 4);
  let at = 0;
  for (let y = rect.y; y < rect.y + rect.height; y += 1) {
    const row = y * picture.width;
    for (let x = rect.x; x < rect.x + rect.width; x += 1) {
      const colour = PALETTE[picture.pixels[row + x] ?? 0];
      rgba[at] = colour?.rgb[0] ?? 0;
      rgba[at + 1] = colour?.rgb[1] ?? 0;
      rgba[at + 2] = colour?.rgb[2] ?? 0;
      rgba[at + 3] = 255;
      at += 4;
    }
  }
  return rgba;
}
