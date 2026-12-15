/**
 * The checks every opened chip's drawing must pass: its die in true
 * proportion, its units and parts apart and on it, its pins run in to their
 * pads without crossing, and everything explained.
 */

import { expect } from "vitest";
import type { ChipPlan, PlannedChip } from "../views/dies/chip-plan";
import type { Box, Die } from "../views/dies/die";
import { bondWire } from "../views/dies/package";
import type { Spot } from "../views/dies/silicon";
import { inside, overlaps } from "./floorplan";

/** A little, in a drawing's units: boxes that share an edge meet to within rounding. */
const ROUNDING = 1e-6;

const shrunk = (box: Box): Box => ({
  x: box.x + ROUNDING,
  y: box.y + ROUNDING,
  width: box.width - 2 * ROUNDING,
  height: box.height - 2 * ROUNDING,
});

const apart = (one: Box, other: Box) => !overlaps(shrunk(one), shrunk(other));

/** Whether `box` is covered by `boxes` together, seen at a grid of places in it. */
function covered(box: Box, boxes: readonly Box[]): boolean {
  const steps = [0.02, 0.25, 0.5, 0.75, 0.98];
  return steps.every((across) =>
    steps.every((down) => {
      const x = box.x + box.width * across;
      const y = box.y + box.height * down;
      return boxes.some(
        (each) =>
          x >= each.x && x <= each.x + each.width && y >= each.y && y <= each.y + each.height,
      );
    }),
  );
}

/** How wide the gap is between two boxes side by side, or one above the other; undefined if they are neither. */
function gapBetween(one: Box, other: Box): number | undefined {
  const across = Math.max(one.x - other.x - other.width, other.x - one.x - one.width);
  const down = Math.max(one.y - other.y - other.height, other.y - one.y - one.height);
  return across < 0 === down < 0 ? undefined : Math.max(across, down);
}

/** A gap this narrow, in a drawing's units, looks like an edge drawn twice. */
const SLIVER = 5;

/** Checks that units side by side share a wall or stand clear of each other, and differ in colour or shade. */
function expectCleanWalls({ units }: ChipPlan): void {
  for (const [index, unit] of units.entries()) {
    for (const other of units.slice(index + 1)) {
      const gaps = unit.boxes.flatMap((one) =>
        other.boxes.flatMap((two) => gapBetween(one, two) ?? []),
      );
      const slivers = gaps.filter((gap) => gap > 0 && gap < SLIVER);
      expect(slivers, `between ${unit.id} and ${other.id}`).toEqual([]);
      if (gaps.includes(0)) {
        expect([unit.dye, unit.shade], `${unit.id} beside ${other.id}`).not.toEqual([
          other.dye,
          other.shade,
        ]);
      }
    }
  }
}

/** Whether two lines cross: not those that only touch. */
function cross([a, b]: readonly [Spot, Spot], [c, d]: readonly [Spot, Spot]): boolean {
  const side = (from: Spot, to: Spot, at: Spot) =>
    Math.sign((to.x - from.x) * (at.y - from.y) - (to.y - from.y) * (at.x - from.x));
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
}

/** Checks that each of `chip`'s pins runs in to its own pad, crossing no other's way. */
function expectClearRuns(chip: PlannedChip): void {
  const ways = chip.package.pins.map((pin) => {
    const spots = [...pin.lead, bondWire(pin)[1]];
    return spots.slice(1).map((to, index): readonly [Spot, Spot] => [spots[index] ?? to, to]);
  });
  for (const [index, way] of ways.entries()) {
    for (const [offset, other] of ways.slice(index + 1).entries()) {
      const crossing = way.some((one) => other.some((two) => cross(one, two)));
      expect(crossing, `pins ${String(index + 1)} and ${String(index + offset + 2)}`).toBe(false);
    }
  }
}

/** Checks `plan`, and the units `die` draws on it. */
export async function expectTidyChipPlan(plan: ChipPlan, die: Die): Promise<void> {
  const drawing = { x: 0, y: 0, width: plan.width, height: plan.height };
  expect([die.width, die.height]).toEqual([plan.width, plan.height]);
  const dies = plan.chips.map((chip) => chip.package.die);
  const onDie = (box: Box) => dies.some((on) => inside(shrunk(box), on));

  for (const chip of plan.chips) {
    const { body, pins } = chip.package;
    expect(inside(body, drawing), chip.marking).toBe(true);
    expect(inside(chip.package.die, body), chip.marking).toBe(true);
    expect(chip.pinNames).toHaveLength(pins.length);
    const metal = await chip.metal();
    const [long, short] = [chip.package.die.width, chip.package.die.height];
    const ratio = long / short;
    const traced = metal.width / metal.height;
    expect(Math.min(Math.abs(ratio - traced), Math.abs(ratio - 1 / traced))).toBeLessThan(1e-6);
    expect(metal.pads).toHaveLength(pins.length);
    for (const [index, pin] of pins.entries()) {
      expect(inside(pin.pad, chip.package.die), `pad ${String(pin.number)}`).toBe(true);
      expect(inside(pin.pin, drawing), `pin ${String(pin.number)}`).toBe(true);
      for (const other of pins.slice(index + 1)) {
        expect(
          apart(pin.pad, other.pad),
          `pads ${String(pin.number)}, ${String(other.number)}`,
        ).toBe(true);
      }
    }
    expectClearRuns(chip);
  }

  expect(plan.units.map(({ id }) => id).sort()).toEqual(die.blocks.map(({ id }) => id).sort());
  expectCleanWalls(plan);
  const units = die.blocks.map((block) => ({
    id: block.id,
    boxes: [block, ...(block.more ?? [])],
  }));
  const parts = plan.parts.map((part) => ({ id: part.id, boxes: part.boxes }));
  for (const shapes of [units, parts]) {
    expect(new Set(shapes.map(({ id }) => id)).size).toBe(shapes.length);
    for (const [index, shape] of shapes.entries()) {
      expect(shape.boxes.every(onDie), shape.id).toBe(true);
      for (const other of shapes.slice(index + 1)) {
        const clear = shape.boxes.every((one) => other.boxes.every((two) => apart(one, two)));
        expect(clear, `${shape.id} and ${other.id}`).toBe(true);
      }
    }
  }
  for (const part of plan.parts) {
    expect(part.info.paragraphs.length, part.id).toBeGreaterThan(0);
    for (const unit of units) {
      if (unit.id === part.unit) {
        expect(
          part.boxes.every((box) => covered(box, unit.boxes)),
          `${part.id} in ${unit.id}`,
        ).toBe(true);
      } else {
        const clear = part.boxes.every((one) => unit.boxes.every((two) => apart(one, two)));
        expect(clear, `${part.id} and ${unit.id}`).toBe(true);
      }
    }
  }
  const known = new Set(plan.parts.map((part) => part.id));
  const named = [
    ...plan.parts.flatMap((part) => part.joined),
    ...plan.chips.flatMap((chip) => Object.values(chip.serves).flatMap((ids) => ids ?? [])),
  ];
  expect(named.filter((id) => !known.has(id))).toEqual([]);
}
