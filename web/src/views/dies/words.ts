/**
 * The words on a die. A die is too crowded for its names at one size, so it
 * is lettered as a map is: words keep about the same size on the screen
 * however far in the drawing is zoomed, each is left out until its place
 * has room for it, and so more appear the closer one looks.
 */

import type { Box } from "./die";

/** How wide a letter is in the drawing's monospaced type, and how far apart lines are, as parts of the type's size. */
const ADVANCE = 0.6;
const LEADING = 1.3;

/** The sizes words are drawn at, in CSS pixels: as they like to be, and the smallest worth drawing. */
const TITLE = { wanted: 13, least: 7 } as const;
const LINE = { wanted: 11, least: 7.5 } as const;

/** One line of a place's words, in the drawing's units, from its left end along its baseline. */
export interface Word {
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly size: number;
}

/** A place's words: its name, and its lines if there is room; `turned` if they run up it. */
export interface Words {
  readonly title: Word;
  readonly lines: readonly Word[];
  /** Where the words turn a quarter turn anticlockwise about, when they run up the place. */
  readonly turned: { readonly x: number; readonly y: number } | undefined;
  /** The room they take, before they are turned. */
  readonly plate: Box;
}

/** The size, in CSS pixels, that `text` fits a space `across` × `down` CSS pixels at, no larger than it likes to be. */
function fitted(text: string, across: number, down: number, wanted: number): number {
  return Math.min(wanted, across / (Math.max(text.length, 1) * ADVANCE), down / LEADING);
}

/** The words of a place `across` × `down` CSS pixels, laid out from its top left, in CSS pixels; undefined if its name does not fit. */
function layOut(title: string, lines: readonly string[], across: number, down: number) {
  const inset = Math.min(5, across * 0.06, down * 0.12);
  const [wide, tall] = [across - 2 * inset, down - 2 * inset];
  const size = fitted(title, wide, tall, TITLE.wanted);
  if (size < TITLE.least) {
    return undefined;
  }
  const placed = [{ text: title, x: inset, y: inset + size, size }];
  let top = inset + size * LEADING;
  for (const text of lines) {
    const lineSize = fitted(text, wide, LINE.wanted * LEADING, LINE.wanted);
    if (lineSize < LINE.least || top + lineSize * LEADING > inset + tall) {
      break;
    }
    placed.push({ text, x: inset, y: top + lineSize, size: lineSize });
    top += lineSize * LEADING;
  }
  return {
    placed,
    width: Math.max(...placed.map((line) => line.text.length * line.size * ADVANCE)),
    bottom: top,
  };
}

/**
 * The words for `box`, a place of the drawing, when a unit of the drawing
 * takes `px` CSS pixels: undefined if not even its name fits. A tall, narrow
 * place whose name does not fit across it has it running up it.
 */
export function wordsFor(
  box: Box,
  title: string,
  lines: readonly string[],
  px: number,
): Words | undefined {
  const [across, down] = [box.width * px, box.height * px];
  const level = layOut(title, lines, across, down);
  const upright = down > across * 1.4 ? layOut(title, lines, down, across) : undefined;
  const better =
    upright !== undefined &&
    (level === undefined || (upright.placed[0]?.size ?? 0) > (level.placed[0]?.size ?? 0) * 1.2);
  const chosen = better ? upright : level;
  if (chosen === undefined) {
    return undefined;
  }
  // Words that run up a place start at its bottom left.
  const corner = better ? { x: box.x, y: box.y + box.height } : { x: box.x, y: box.y };
  const [name, ...rest] = chosen.placed.map(({ text, x, y, size }) => ({
    text,
    x: corner.x + x / px,
    y: corner.y + y / px,
    size: size / px,
  }));
  return name === undefined
    ? undefined
    : {
        title: name,
        lines: rest,
        turned: better ? corner : undefined,
        plate: {
          x: corner.x,
          y: corner.y,
          width: chosen.width / px + 2 * (name.x - corner.x),
          height: chosen.bottom / px,
        },
      };
}

/** The box a place's words cover, turned if they are. */
export function coverOf(words: Words): Box {
  const { plate, turned } = words;
  return turned === undefined
    ? plate
    : {
        x: turned.x + (plate.y - turned.y),
        y: turned.y - (plate.x - turned.x) - plate.width,
        width: plate.height,
        height: plate.width,
      };
}

function meets(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/**
 * The name of `box` where nothing in `taken` covers it: at its top left if
 * that is free, else in the widest strip of the box that is clear beside or
 * below what is in the way; undefined if there is no room for it.
 */
export function nameClearOf(
  box: Box,
  name: string,
  taken: readonly Box[],
  px: number,
): Words | undefined {
  const [inTheWay] = taken.filter((each) => meets(each, box));
  if (inTheWay === undefined) {
    return wordsFor(box, name, [], px);
  }
  const right = box.x + box.width;
  const bottom = box.y + box.height;
  const strips: readonly Box[] = [
    // Below it, beside it, and above it.
    { ...box, y: inTheWay.y + inTheWay.height, height: bottom - inTheWay.y - inTheWay.height },
    { ...box, x: inTheWay.x + inTheWay.width, width: right - inTheWay.x - inTheWay.width },
    { ...box, height: inTheWay.y - box.y },
  ];
  const laid = strips.flatMap((strip) =>
    strip.width <= 0 || strip.height <= 0 ? [] : (wordsFor(strip, name, [], px) ?? []),
  );
  return laid
    .filter((words) => !taken.some((each) => meets(each, coverOf(words))))
    .sort((a, b) => b.title.size - a.title.size)[0];
}

/** How many sizes a doubling of the zoom is taken in, so that words are laid out again only now and then as a drawing is zoomed. */
const STEPS = 4;

/** `px` taken down to the nearest of a few sizes to lay words out at. */
export function steady(px: number): number {
  return px <= 0 ? 0 : 2 ** (Math.floor(Math.log2(px) * STEPS) / STEPS);
}
