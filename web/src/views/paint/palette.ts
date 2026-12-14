/**
 * The colours of a tracer's reading of a board (`docs/board-paint.md`), from
 * `palette.json`, the one copy that `scripts/boardtrace/paint.py` writes and
 * reads its pictures with.
 */

import source from "./palette.json?raw";

/** One thing a pixel of a reading can say. */
export interface Colour {
  /** What the tracer calls it. */
  readonly name: string;
  /** What the tool calls it. */
  readonly label: string;
  readonly rgb: readonly [number, number, number];
}

const isByte = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 255;

function colourOf(value: unknown): Colour {
  if (
    typeof value === "object" &&
    value !== null &&
    "name" in value &&
    "label" in value &&
    "rgb" in value &&
    typeof value.name === "string" &&
    typeof value.label === "string" &&
    Array.isArray(value.rgb) &&
    value.rgb.length === 3 &&
    value.rgb.every(isByte)
  ) {
    const [red, green, blue] = value.rgb as [number, number, number];
    return { name: value.name, label: value.label, rgb: [red, green, blue] };
  }
  throw new Error("a colour is { name, label, rgb: [red, green, blue] }");
}

/** A palette from its JSON; throws on anything it cannot read. */
export function parsePalette(text: string): readonly Colour[] {
  const data: unknown = JSON.parse(text);
  if (
    typeof data !== "object" ||
    data === null ||
    !("colours" in data) ||
    !Array.isArray(data.colours)
  ) {
    throw new Error("a palette is { colours: [...] }");
  }
  return data.colours.map(colourOf);
}

/** Every colour, a pixel's index its place here. */
export const PALETTE = parsePalette(source);

/** The index of where nothing is traced: never painted, and never painted over. */
export const NONE = 0;

/** The indices to paint with: every colour but {@link NONE}. */
export const PAINTS: readonly number[] = PALETTE.map((_, index) => index).filter(
  (index) => index !== NONE,
);

/** A colour as CSS, such as `#14462e`. */
export function cssOf(colour: Colour): string {
  return `#${colour.rgb.map((part) => part.toString(16).padStart(2, "0")).join("")}`;
}
