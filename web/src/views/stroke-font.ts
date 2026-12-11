/**
 * Our single-stroke font, in the plotter style circuit boards are printed
 * in, for the printing on traced boards. The glyphs are in
 * `fonts/silkscreen.json` (its `about` says how they are written), the one
 * copy that `scripts/boardtrace/font.py` fits labels to the photograph with,
 * laid out here exactly as there.
 */

import type { Point } from "./board-trace";
import source from "./fonts/silkscreen.json?raw";

/** A font, its glyphs sampled into polylines. */
export interface StrokeFont {
  /** A glyph cell's width, in capital heights: the font is monospaced. */
  readonly advance: number;
  /** How wide a glyph's strokes reach in its cell, in capital heights. */
  readonly width: number;
  readonly glyphs: ReadonlyMap<string, readonly (readonly Point[])[]>;
}

/** Where a line of text goes. */
export interface Placement {
  /** Its middle. */
  readonly at: Point;
  /** Its capitals' height. */
  readonly size: number;
  /** Degrees clockwise about its middle, from left to right. */
  readonly angle: number;
  /** The cell's width in capital heights, if not the font's own. */
  readonly advance?: number | undefined;
}

const isNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

const isPoint = (value: unknown): value is Point =>
  Array.isArray(value) && value.length === 2 && value.every(isNumber);

function arcPoints(arc: unknown, step: number): Point[] {
  if (!Array.isArray(arc) || arc.length !== 6 || !arc.every(isNumber)) {
    throw new Error("an arc is [cx, cy, rx, ry, from, to]");
  }
  const [cx, cy, rx, ry, from, to] = arc as [number, number, number, number, number, number];
  const count = Math.max(2, Math.ceil(Math.abs(to - from) / step) + 1);
  return Array.from({ length: count }, (_, index) => {
    const angle = ((from + ((to - from) * index) / (count - 1)) * Math.PI) / 180;
    return [cx + rx * Math.cos(angle), cy + ry * Math.sin(angle)];
  });
}

function strokeOf(stroke: unknown, step: number): Point[] {
  if (!Array.isArray(stroke)) {
    throw new Error("a stroke is a list of points and arcs");
  }
  return stroke.flatMap((item: unknown): Point[] => {
    if (isPoint(item)) {
      return [item];
    }
    if (typeof item === "object" && item !== null && "arc" in item) {
      return arcPoints(item.arc, step);
    }
    throw new Error("a stroke's items are points [x, y] and arcs {arc: [...]}");
  });
}

/** A font from its JSON, its arcs sampled; throws on anything it cannot read. */
export function parseFont(text: string): StrokeFont {
  const data: unknown = JSON.parse(text);
  if (typeof data !== "object" || data === null) {
    throw new Error("a font is an object");
  }
  const { advance, width, arcStep, glyphs } = data as Record<string, unknown>;
  if (!isNumber(advance) || !isNumber(width) || !isNumber(arcStep) || arcStep <= 0) {
    throw new Error("a font needs an advance, a width and an arcStep");
  }
  if (typeof glyphs !== "object" || glyphs === null) {
    throw new Error("a font's glyphs are an object");
  }
  const sampled = new Map<string, readonly (readonly Point[])[]>();
  for (const [character, strokes] of Object.entries(glyphs)) {
    if (!Array.isArray(strokes)) {
      throw new Error(`glyph ${character} is a list of strokes`);
    }
    sampled.set(
      character,
      strokes.map((stroke: unknown) => strokeOf(stroke, arcStep)),
    );
  }
  return { advance, width, glyphs: sampled };
}

/** The font the boards' printing is drawn in. */
export const SILKSCREEN: StrokeFont = parseFont(source);

/** Whether `font` has a glyph for `character`. */
export function canDraw(character: string, font: StrokeFont = SILKSCREEN): boolean {
  return font.glyphs.has(character);
}

/** How wide `text` is in capital heights, from its first glyph's left edge to its last's right. */
export function textWidth(text: string, advance: number, font: StrokeFont = SILKSCREEN): number {
  return text.length === 0 ? 0 : (Array.from(text).length - 1) * advance + font.width;
}

/**
 * `text`'s strokes as polylines, placed as `placement` says. A character
 * the font has no glyph for is a gap.
 */
export function textLines(
  text: string,
  { at, size, angle, advance }: Placement,
  font: StrokeFont = SILKSCREEN,
): Point[][] {
  const step = advance ?? font.advance;
  const left = -textWidth(text, step, font) / 2;
  const turn = (angle * Math.PI) / 180;
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  return Array.from(text).flatMap((character, index) =>
    (font.glyphs.get(character) ?? []).map((stroke) =>
      stroke.map(([x, y]): Point => {
        const u = (left + index * step + x) * size;
        const v = (y - 0.5) * size;
        return [at[0] + u * cos - v * sin, at[1] + u * sin + v * cos];
      }),
    ),
  );
}
