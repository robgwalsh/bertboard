/**
 * The checks every die drawn as its floor plan must pass: units and
 * regions apart and on the die, pads apart, and every word inside what it
 * names and clear of everything else.
 */

import { expect } from "vitest";
import { WORDS, type Box, type Die } from "../views/dies/die";
import { padBox, padLabel, type FloorPlan, type Mark } from "../views/dies/floorplan";

export function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

export function inside(inner: Box, outer: Box): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  );
}

/** The middle of `box`. */
export function middle(box: Box): { readonly x: number; readonly y: number } {
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Sizes of the die's words, in its units, as the stylesheet sets them. */
export const TEXT_SIZE = { title: 18, line: 15, pin: 10 } as const;

/** The box a line of monospaced text covers: each character advances 0.6 of its size. */
export function textBox(
  x: number,
  y: number,
  text: string,
  size: number,
  anchor: "start" | "middle" | "end",
): Box {
  const width = text.length * size * 0.6;
  const left = anchor === "start" ? x : anchor === "middle" ? x - width / 2 : x - width;
  return { x: left, y: y - size * 0.8, width, height: size };
}

/** The boxes a block's title and lines cover. */
export function blockWords(block: Die["blocks"][number]): Box[] {
  return [
    textBox(block.x + WORDS.left, block.y + WORDS.title, block.title, TEXT_SIZE.title, "start"),
    ...block.lines.map((line, index) =>
      textBox(
        block.x + WORDS.left,
        block.y + WORDS.line + index * WORDS.stride,
        line,
        TEXT_SIZE.line,
        "start",
      ),
    ),
  ];
}

function markBox(mark: Mark): Box {
  return textBox(mark.x, mark.y, mark.label, TEXT_SIZE.pin, mark.anchor ?? "start");
}

/** Whether a region's or part's name fits inside it, across or up it. */
function nameFits(region: FloorPlan["regions"][number]): boolean {
  const length = region.label.length * TEXT_SIZE.pin * 0.6 + 6;
  return region.vertical === true
    ? length <= region.height && region.width >= TEXT_SIZE.pin + 4
    : length <= region.width && region.height >= TEXT_SIZE.pin + 6;
}

/** Checks that `plan`, drawn under `die`'s blocks, keeps everything apart and every word in its place. */
export function expectTidyFloorPlan(plan: FloorPlan, die: Die): void {
  expect([die.width, die.height]).toEqual([plan.width, plan.height]);
  const drawing = { x: 0, y: 0, width: plan.width, height: plan.height };
  const onDie = (box: Box) => inside(box, drawing) && plan.dies.some((on) => inside(box, on));
  for (const [index, one] of plan.dies.entries()) {
    for (const other of plan.dies.slice(index + 1)) {
      expect(overlaps(one, other), "dies").toBe(false);
    }
  }
  const shapes: { readonly name: string; readonly box: Box }[] = [
    ...die.blocks.map((block) => ({ name: block.id, box: block })),
    ...plan.regions.map((region) => ({ name: region.label, box: region })),
  ];
  for (const [index, shape] of shapes.entries()) {
    expect(onDie(shape.box), shape.name).toBe(true);
    for (const other of shapes.slice(index + 1)) {
      expect(overlaps(shape.box, other.box), `${shape.name} and ${other.name}`).toBe(false);
    }
    for (const outline of plan.outlines) {
      const clear = inside(shape.box, outline) || !overlaps(shape.box, outline);
      expect(clear, `${shape.name} and ${outline.label}`).toBe(true);
    }
  }
  for (const block of die.blocks) {
    for (const word of blockWords(block)) {
      expect(inside(word, block), `${block.id}'s words`).toBe(true);
    }
  }
  for (const region of [...plan.regions, ...plan.parts]) {
    expect(nameFits(region), region.label).toBe(true);
  }
  for (const part of plan.parts) {
    const owner = die.blocks.find((block) => inside(part, block));
    expect(owner, `${part.label} is inside a unit`).toBeDefined();
    if (owner !== undefined) {
      for (const word of blockWords(owner)) {
        expect(overlaps(part, word), `${part.label} and ${owner.id}'s words`).toBe(false);
      }
    }
  }
  const pads = plan.pads.map((pad) => ({ name: pad.name, box: padBox(pad, plan.padSize) }));
  for (const [index, pad] of pads.entries()) {
    expect(onDie(pad.box), pad.name).toBe(true);
    for (const other of pads.slice(index + 1)) {
      expect(overlaps(pad.box, other.box), `${pad.name} and ${other.name}`).toBe(false);
    }
  }
  const words = [
    ...plan.pads.map((pad) => {
      const label = padLabel(pad, plan.padSize, plan.board);
      const length = pad.name.length * TEXT_SIZE.pin * 0.6;
      return {
        name: pad.name,
        // A name running down covers a column from its start, its glyphs to the right of it.
        box:
          label.down === true
            ? { x: label.x, y: label.y, width: TEXT_SIZE.pin, height: length }
            : textBox(label.x, label.y, pad.name, TEXT_SIZE.pin, label.anchor),
      };
    }),
    ...plan.marks.map((mark) => ({ name: mark.label, box: markBox(mark) })),
  ];
  for (const word of words) {
    expect(onDie(word.box), word.name).toBe(true);
    for (const shape of [...shapes, ...pads]) {
      expect(overlaps(word.box, shape.box), `${word.name} and ${shape.name}`).toBe(false);
    }
  }
}
