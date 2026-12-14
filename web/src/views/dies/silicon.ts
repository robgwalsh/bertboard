/**
 * A chip's die as it is measured and traced, in its own picture's pixels,
 * and where a drawing puts it. Pictures of dies are published whichever way
 * up the photographer had them; in its package a die lies so that its bond
 * pads face their pins, so each is drawn turned that way.
 */

import type { Box } from "./die";

/** A die's metal, traced from its mask (`traced/dies/`): paths, in the mask's pixels. */
export interface TracedDie {
  readonly width: number;
  readonly height: number;
  readonly power: string;
  readonly ground: string;
  readonly signal: string;
  /** The signal metal each bond pad is one piece with, by pin, pin 1 first; empty for a pad on a supply. */
  readonly pads: readonly string[];
}

/** How far a die's picture is turned, in degrees clockwise, to lie as it does in its package. */
export type Turn = 0 | 90 | 180 | 270;

export interface Spot {
  readonly x: number;
  readonly y: number;
}

/** A die put in a drawing: maps places in its picture to places in the drawing. */
export interface PlacedDie {
  /** The die in the drawing. */
  readonly box: Box;
  /** Drawing units to a pixel of the picture. */
  readonly scale: number;
  readonly spot: (x: number, y: number) => Spot;
  readonly boxOf: (box: Box) => Box;
  /** The SVG transform that draws the picture's paths in place. */
  readonly transform: string;
}

/** The die whose picture is `picture` pixels, turned by `turn`, with its top left at `at` in the drawing and `scale` units to a pixel. */
export function placeDie(
  picture: { readonly width: number; readonly height: number },
  turn: Turn,
  at: Spot,
  scale: number,
): PlacedDie {
  const { width, height } = picture;
  // The turned axes: where a step right and a step down in the picture go, and where its corner lands.
  const [a, b, c, d, e, f] = (
    {
      0: [1, 0, 0, 1, 0, 0],
      90: [0, 1, -1, 0, height, 0],
      180: [-1, 0, 0, -1, width, height],
      270: [0, -1, 1, 0, 0, width],
    } as const
  )[turn];
  const spot = (x: number, y: number): Spot => ({
    x: at.x + (a * x + c * y + e) * scale,
    y: at.y + (b * x + d * y + f) * scale,
  });
  const boxOf = (box: Box): Box => {
    const one = spot(box.x, box.y);
    const other = spot(box.x + box.width, box.y + box.height);
    return {
      x: Math.min(one.x, other.x),
      y: Math.min(one.y, other.y),
      width: Math.abs(other.x - one.x),
      height: Math.abs(other.y - one.y),
    };
  };
  const matrix = [a * scale, b * scale, c * scale, d * scale, at.x + e * scale, at.y + f * scale];
  return {
    box: boxOf({ x: 0, y: 0, width, height }),
    scale,
    spot,
    boxOf,
    transform: `matrix(${matrix.map((value) => String(Number(value.toFixed(5)))).join(" ")})`,
  };
}

/** The box from `x0`, `y0` to `x1`, `y1`: how a measured box is most easily written. */
export function span(x0: number, y0: number, x1: number, y1: number): Box {
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/** The outline round `boxes`, which touch or overlap, or stand apart: one path, with no lines where two meet. */
export function outlineOf(boxes: readonly Box[]): string {
  const xs = [...new Set(boxes.flatMap((box) => [box.x, box.x + box.width]))].sort((a, b) => a - b);
  const ys = [...new Set(boxes.flatMap((box) => [box.y, box.y + box.height]))].sort(
    (a, b) => a - b,
  );
  const covered = (column: number, row: number): boolean => {
    const [left, right, top, bottom] = [xs[column], xs[column + 1], ys[row], ys[row + 1]];
    if (left === undefined || right === undefined || top === undefined || bottom === undefined) {
      return false;
    }
    return boxes.some(
      (box) =>
        box.x <= left && right <= box.x + box.width && box.y <= top && bottom <= box.y + box.height,
    );
  };
  // Each edge between covered and not, with what is covered on its right.
  const next = new Map<string, { to: string; x: number; y: number }[]>();
  const key = (column: number, row: number) => `${String(column)},${String(row)}`;
  const edge = (c0: number, r0: number, c1: number, r1: number) => {
    const from = key(c0, r0);
    next.set(from, [
      ...(next.get(from) ?? []),
      { to: key(c1, r1), x: xs[c1] ?? 0, y: ys[r1] ?? 0 },
    ]);
  };
  for (let column = 0; column < xs.length - 1; column++) {
    for (let row = 0; row < ys.length - 1; row++) {
      if (!covered(column, row)) {
        continue;
      }
      if (!covered(column, row - 1)) edge(column, row, column + 1, row);
      if (!covered(column + 1, row)) edge(column + 1, row, column + 1, row + 1);
      if (!covered(column, row + 1)) edge(column + 1, row + 1, column, row + 1);
      if (!covered(column - 1, row)) edge(column, row + 1, column, row);
    }
  }
  let path = "";
  for (;;) {
    const [start] = next.keys();
    if (start === undefined) {
      return path;
    }
    let at = start;
    let command = "M";
    do {
      const steps = next.get(at) ?? [];
      const step = steps.pop();
      if (steps.length === 0) {
        next.delete(at);
      }
      if (step === undefined) {
        break;
      }
      path += `${command}${tenths(step.x)} ${tenths(step.y)}`;
      command = "L";
      at = step.to;
    } while (at !== start);
    path += "Z";
  }
}

/** A coordinate, to a tenth of a unit. */
export function tenths(value: number): string {
  return String(Math.round(value * 10) / 10);
}
