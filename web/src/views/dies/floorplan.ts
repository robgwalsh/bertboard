/**
 * What the Hardware panel's dies drawn as floor plans share: the die, its
 * bond pads and their wires, the circuits a view does not explain (drawn
 * as labelled regions), the parts inside a unit (outlined over it), and
 * the textures that suggest what memory arrays, datapaths and random
 * logic look like under a microscope.
 *
 * Each chip's module places its units where its die has them, measured
 * from a traced layout or a photograph where one exists, and stretches
 * their sizes and the gaps between them to leave room for words, as the
 * mainboard does.
 */

import { WORDS, type Box } from "./die";

/** Which edge of the die a pad is on. */
export type Side = "top" | "right" | "bottom" | "left";

/** A bond pad: the square a wire joins to one of the package's pins. */
export interface Pad {
  /** The signal. */
  readonly name: string;
  readonly side: Side;
  /** The pad's centre. */
  readonly x: number;
  readonly y: number;
  /** Where its bond wire ends, just off the die's edge: an x for the side edges, a y for the others. */
  readonly wireEnd: number;
}

/** Where a pad is: its edge, its signal, and how far along the edge, as a fraction of it. */
export type PadPlace = readonly [side: Side, name: string, along: number];

/** A labelled stretch of the die that is not one of the view's units. */
export interface DieRegion extends Box {
  readonly label: string;
  /** Whether its label runs up the region rather than across it. */
  readonly vertical?: boolean;
}

/** A label at a point. */
export interface Mark {
  readonly label: string;
  readonly x: number;
  readonly y: number;
  readonly anchor?: "start" | "middle" | "end";
}

/**
 * How a texture is drawn: thin rows or columns, the scattered wires of
 * random logic, or the pins of a package on a board.
 */
export type TextureKind = "rows" | "tangle" | "pins";

/** A texture, as a path. */
export interface Texture {
  readonly kind: TextureKind;
  readonly path: string;
}

/** Everything a die drawn as its floor plan shows besides its units. */
export interface FloorPlan {
  /** The drawing's size, in its own units. */
  readonly width: number;
  readonly height: number;
  /**
   * The dies: usually one, which runs past the drawing's edges where the
   * drawing shows only part of it; more for a view of several chips.
   */
  readonly dies: readonly Box[];
  /**
   * Whether it is a circuit board rather than silicon: green, its pads
   * the gold fingers of an edge connector, their names running down from
   * them.
   */
  readonly board?: boolean;
  /** A bond pad's side length. */
  readonly padSize: number;
  readonly pads: readonly Pad[];
  /** Circuits the view does not explain. */
  readonly regions: readonly DieRegion[];
  /** Large areas that hold several units, such as the 2A03's 6502, captioned in a corner. */
  readonly outlines: readonly DieRegion[];
  /** The parts inside units, outlined over them, under their words. */
  readonly parts: readonly DieRegion[];
  /** Signals and notes written on the die. */
  readonly marks: readonly Mark[];
  /** Wide wires, as paths. */
  readonly buses: readonly string[];
  readonly textures: readonly Texture[];
}

/** How far a pad's centre is in from the die's edge, for a pad of side `size`. */
function padInset(size: number): number {
  return 6 + size / 2;
}

/** The pads at `places` around `die`. */
export function placePads(die: Box, size: number, places: readonly PadPlace[]): Pad[] {
  const inset = padInset(size);
  return places.map(([side, name, along]) => {
    const x = die.x + along * die.width;
    const y = die.y + along * die.height;
    switch (side) {
      case "top":
        return { name, side, x, y: die.y + inset, wireEnd: die.y - WIRE_OFF };
      case "bottom":
        return {
          name,
          side,
          x,
          y: die.y + die.height - inset,
          wireEnd: die.y + die.height + WIRE_OFF,
        };
      case "left":
        return { name, side, x: die.x + inset, y, wireEnd: die.x - WIRE_OFF };
      case "right":
        return {
          name,
          side,
          x: die.x + die.width - inset,
          y,
          wireEnd: die.x + die.width + WIRE_OFF,
        };
    }
  });
}

/** The pads `names` spread evenly along `side` of `die`, between fractions `from` and `to`. */
export function padRow(side: Side, names: readonly string[], from: number, to: number): PadPlace[] {
  const step = names.length > 1 ? (to - from) / (names.length - 1) : 0;
  return names.map((name, index) => [side, name, from + index * step] as const);
}

/** Where a pad's name is written, and which way the text runs from there. */
export interface PadLabel {
  readonly x: number;
  readonly y: number;
  readonly anchor: "start" | "middle" | "end";
  /** Whether it runs down the drawing from there, as an edge connector's names do. */
  readonly down?: boolean;
}

/**
 * Where the name of `pad`, of side `size`, goes: inside the die, beside
 * the pad, or for a board's fingers, running down from under them.
 */
export function padLabel(pad: Pad, size: number, board = false): PadLabel {
  const half = size / 2;
  switch (pad.side) {
    case "top":
      return board
        ? { x: pad.x - 3, y: pad.y + half + 5, anchor: "start", down: true }
        : { x: pad.x, y: pad.y + half + 11, anchor: "middle" };
    case "bottom":
      return { x: pad.x, y: pad.y - half - 5, anchor: "middle" };
    case "left":
      return { x: pad.x + half + 5, y: pad.y + 3, anchor: "start" };
    case "right":
      return { x: pad.x - half - 5, y: pad.y + 3, anchor: "end" };
  }
}

/** How far a bond wire runs past the die's edge, toward the package's pin. */
const WIRE_OFF = 8;

/** The bond wire from `pad`, of side `size`, off the die toward its pin. */
export function bondWire(pad: Pad, size: number): string {
  const half = size / 2;
  switch (pad.side) {
    case "top":
      return `M${String(pad.x)} ${String(pad.y - half)}V${String(pad.wireEnd)}`;
    case "bottom":
      return `M${String(pad.x)} ${String(pad.y + half)}V${String(pad.wireEnd)}`;
    case "left":
      return `M${String(pad.x - half)} ${String(pad.y)}H${String(pad.wireEnd)}`;
    case "right":
      return `M${String(pad.x + half)} ${String(pad.y)}H${String(pad.wireEnd)}`;
  }
}

/** The box a pad covers. */
export function padBox(pad: Pad, size: number): Box {
  return { x: pad.x - size / 2, y: pad.y - size / 2, width: size, height: size };
}

/**
 * A map from a box measured on a die's image, in `source`, to the same
 * place in `target`: for drawing a unit's parts where the die has them,
 * scaled to the room the drawing gives it.
 */
export function fitInto(source: Box, target: Box): (box: Box) => Box {
  const scaleX = target.width / source.width;
  const scaleY = target.height / source.height;
  return (box) => {
    const x = Math.round(target.x + (box.x - source.x) * scaleX);
    const y = Math.round(target.y + (box.y - source.y) * scaleY);
    return {
      x,
      y,
      width: Math.round(target.x + (box.x + box.width - source.x) * scaleX) - x,
      height: Math.round(target.y + (box.y + box.height - source.y) * scaleY) - y,
    };
  };
}

/** A part measured on a die's image: its name, its box there, and whether its name runs up it. */
export type PartPlace = readonly [label: string, box: Box, vertical?: "vertical"];

/** The room in `box` under its title and `lines` lines of words, where its parts are drawn. */
export function roomUnderWords(box: Box, lines: number): Box {
  const top = box.y + WORDS.line + WORDS.stride * (lines - 1) + 8;
  return { x: box.x + 10, y: top, width: box.width - 20, height: box.y + box.height - 8 - top };
}

/**
 * A unit's parts, measured on its die's image inside `source`, the unit's
 * own box there, and scaled into the room under the unit's `lines` lines
 * of words in `box`: so they keep the die's arrangement.
 */
export function partsUnderWords(
  box: Box,
  lines: number,
  source: Box,
  parts: readonly PartPlace[],
): DieRegion[] {
  const place = fitInto(source, roomUnderWords(box, lines));
  return parts.map(([label, part, vertical]) => ({
    ...place(part),
    label,
    ...(vertical === undefined ? {} : { vertical: true }),
  }));
}

/** The box from `x0`, `y0` to `x1`, `y1`: how a measured box is most easily written. */
export function span(x0: number, y0: number, x1: number, y1: number): Box {
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/**
 * The pins of a dual in-line package drawn as `box`, `count` along each
 * long side (its top and bottom), standing out from its edges.
 */
export function dipPins(box: Box, count: number): string {
  const step = box.width / count;
  return Array.from({ length: count }, (_, index) => {
    const x = Math.round(box.x + step * (index + 0.5));
    return `M${String(x)} ${String(box.y - 9)}v9M${String(x)} ${String(box.y + box.height)}v9`;
  }).join("");
}

/** Lines across `box`, `count` of them, evenly spaced and clear of its edges. */
export function rows(box: Box, count: number): string {
  const step = box.height / (count + 1);
  return Array.from(
    { length: count },
    (_, index) =>
      `M${String(box.x + 4)} ${String(Math.round(box.y + step * (index + 1)))}h${String(box.width - 8)}`,
  ).join("");
}

/** Lines down `box`, `count` of them, evenly spaced and clear of its edges. */
export function columns(box: Box, count: number): string {
  const step = box.width / (count + 1);
  return Array.from(
    { length: count },
    (_, index) =>
      `M${String(Math.round(box.x + step * (index + 1)))} ${String(box.y + 4)}v${String(box.height - 8)}`,
  ).join("");
}

/** A grid of `across` × `down` lines over `box`: a memory array's cells. */
export function cells(box: Box, across: number, down: number): string {
  return columns(box, across) + rows(box, down);
}

/**
 * Short wires with a bend, scattered over `box` from a fixed seed: the
 * look of random logic, the same on every draw.
 */
export function tangle(box: Box, count: number, seed: number): string {
  let state = seed;
  const next = (spread: number) => {
    state = (state * 48_271) % 2_147_483_647;
    return Math.round((state / 2_147_483_647) * spread);
  };
  return Array.from({ length: count }, () => {
    const x = box.x + 6 + next(box.width - 40);
    const y = box.y + 22 + next(box.height - 30);
    return `M${String(x)} ${String(y)}h${String(6 + next(22))}v${String(next(12) - 6)}`;
  }).join("");
}
