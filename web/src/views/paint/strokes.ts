/**
 * The Board Paint tool's marks: a square brush, a line of squares, and a
 * flood fill. Each paints the picture, records what it changed, and says
 * which part of the picture that was. None paints where nothing is traced.
 */

import type { Change } from "./history";
import { NONE } from "./palette";
import { clipped, union, type Picture, type Point, type Rect } from "./picture";

/** The thinnest and thickest a brush or line can be, in pixels. */
export const MIN_SIZE = 1;
export const MAX_SIZE = 64;

/** A thickness kept to whole pixels within what the tools allow. */
export function sizeWithin(size: number): number {
  return Math.min(MAX_SIZE, Math.max(MIN_SIZE, Math.round(size)));
}

/** The square a brush of `size` covers with its middle on `at`. */
export function squareAt(at: Point, size: number): Rect {
  const lead = Math.floor(size / 2);
  return { x: at.x - lead, y: at.y - lead, width: size, height: size };
}

function fillRect(picture: Picture, change: Change, rect: Rect): Rect | undefined {
  const inside = clipped(picture, rect);
  if (inside === undefined) {
    return undefined;
  }
  for (let y = inside.y; y < inside.y + inside.height; y += 1) {
    const row = y * picture.width;
    for (let x = inside.x; x < inside.x + inside.width; x += 1) {
      const old = picture.pixels[row + x];
      if (old !== undefined && old !== NONE && old !== change.colour) {
        change.record(row + x, old);
        picture.pixels[row + x] = change.colour;
      }
    }
  }
  return inside;
}

/** One press of a square brush of `size` on `at`. */
export function stamp(picture: Picture, change: Change, at: Point, size: number): Rect | undefined {
  return fillRect(picture, change, squareAt(at, size));
}

/** A straight line from `from` to `to`, `size` thick: the brush pressed on every pixel of Bresenham's line. */
export function segment(
  picture: Picture,
  change: Change,
  from: Point,
  to: Point,
  size: number,
): Rect | undefined {
  const dx = Math.abs(to.x - from.x);
  const dy = Math.abs(to.y - from.y);
  const stepX = from.x < to.x ? 1 : -1;
  const stepY = from.y < to.y ? 1 : -1;
  let error = dx - dy;
  let { x, y } = from;
  let rect: Rect | undefined;
  for (;;) {
    rect = union(rect, stamp(picture, change, { x, y }, size));
    if (x === to.x && y === to.y) {
      return rect;
    }
    const twice = error * 2;
    if (twice > -dy) {
      error -= dy;
      x += stepX;
    }
    if (twice < dx) {
      error += dx;
      y += stepY;
    }
  }
}

/**
 * Where a line from `from` towards `to` ends when it must run at 0°, 45° or
 * 90°, as a board's tracks do: along the nearest of those, as far as `to`
 * reaches along it.
 */
export function snapped(from: Point, to: Point): Point {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const eighth = Math.round(Math.atan2(dy, dx) / (Math.PI / 4));
  if (eighth % 2 !== 0) {
    const reach = Math.round((Math.abs(dx) + Math.abs(dy)) / 2);
    return { x: from.x + Math.sign(dx) * reach, y: from.y + Math.sign(dy) * reach };
  }
  return eighth % 4 === 0 ? { x: to.x, y: from.y } : { x: from.x, y: to.y };
}

/**
 * Fills the area of one colour that `at` is in, out to pixels of any other
 * colour, joined along edges and not corners. Nothing is filled where nothing
 * is traced, or where the area is already the colour.
 */
export function flood(picture: Picture, change: Change, at: Point): Rect | undefined {
  const { width, height, pixels } = picture;
  if (at.x < 0 || at.y < 0 || at.x >= width || at.y >= height) {
    return undefined;
  }
  const target = pixels[at.y * width + at.x];
  if (target === undefined || target === NONE || target === change.colour) {
    return undefined;
  }
  let left = at.x;
  let right = at.x;
  let top = at.y;
  let bottom = at.y;
  // Each entry is a pixel of the area, as its offset; a row is filled whole from it.
  const waiting = [at.y * width + at.x];
  for (let seed = waiting.pop(); seed !== undefined; seed = waiting.pop()) {
    if (pixels[seed] !== target) {
      continue;
    }
    const y = Math.floor(seed / width);
    const row = y * width;
    let from = seed - row;
    while (from > 0 && pixels[row + from - 1] === target) {
      from -= 1;
    }
    let to = seed - row;
    while (to < width - 1 && pixels[row + to + 1] === target) {
      to += 1;
    }
    for (let x = from; x <= to; x += 1) {
      change.record(row + x, target);
      pixels[row + x] = change.colour;
    }
    left = Math.min(left, from);
    right = Math.max(right, to);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
    // One seed for each run of the area in the rows above and below.
    for (const next of [row - width, row + width]) {
      if (next < 0 || next >= width * height) {
        continue;
      }
      let inRun = false;
      for (let x = from; x <= to; x += 1) {
        const same = pixels[next + x] === target;
        if (same && !inRun) {
          waiting.push(next + x);
        }
        inRun = same;
      }
    }
  }
  return { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}
