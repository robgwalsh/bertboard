/**
 * Tidies a plan measured off a die one box at a time. Circuits that share a
 * wall on the die are measured each with an edge of its own there, a few
 * pixels apart, so drawn as they were measured their edges double up or
 * leave slivers between them. Here edges that nearly meet are brought to
 * one line between them, and each line between two parts is drawn once.
 */

import type { Box } from "./die";
import { tenths } from "./silicon";

/** How far from a place, in the drawing's units, an edge may be and still belong to the line there. */
const REACH = 17;

/** The most of a box's own size an edge of it may move by, so that small boxes keep their shape. */
const MOST = 1 / 3;

/** Lines are put on eighths of a unit, which add up exactly, so that boxes sharing one truly meet. */
const STEP = 8;

/** One edge of a box along one axis: where it starts, or where it ends. */
interface Edge {
  readonly box: number;
  readonly ends: boolean;
  readonly at: number;
  /** Whether it stays where it is. */
  readonly held: boolean;
  /** How far it may be from the others on its line. */
  readonly reach: number;
  /** What its box covers across the axis. */
  readonly from: number;
  readonly to: number;
}

type Axis = "x" | "y";

function edgesOf(boxes: readonly Box[], held: number, axis: Axis): Edge[] {
  return boxes.flatMap((box, index) => {
    const [at, size, from, across] =
      axis === "x" ? [box.x, box.width, box.y, box.height] : [box.y, box.height, box.x, box.width];
    const stays = index < held;
    const common = {
      box: index,
      held: stays,
      reach: stays ? REACH : Math.min(REACH, size * MOST),
      from,
      to: from + across,
    };
    return [
      { ...common, ends: false, at },
      { ...common, ends: true, at: at + size },
    ];
  });
}

/** Whether `edges` can share a line: none too far off, no box flattened, and nothing held moved. */
function canShare(edges: readonly Edge[]): boolean {
  const places = edges.map(({ at }) => at);
  const spread = Math.max(...places) - Math.min(...places);
  const starts = new Set(edges.filter(({ ends }) => !ends).map(({ box }) => box));
  const held = new Set(edges.filter((edge) => edge.held).map(({ at }) => at));
  return (
    edges.every(({ reach }) => spread <= reach) &&
    !edges.some(({ ends, box }) => ends && starts.has(box)) &&
    held.size <= 1
  );
}

/** Where each box starts and ends along `axis` once its edges are on their lines. */
function lineUp(boxes: readonly Box[], held: number, axis: Axis): [start: number, end: number][] {
  const edges = edgesOf(boxes, held, axis);
  const lineOf = new Map(edges.map((edge) => [edge, [edge]]));
  const pairs = edges.flatMap((one, index) =>
    edges
      .slice(index + 1)
      .filter(
        (other) =>
          Math.abs(one.at - other.at) <= REACH &&
          Math.min(one.to, other.to) - Math.max(one.from, other.from) >= -REACH,
      )
      .map((other) => [one, other] as const),
  );
  // The nearest first, so that an edge goes to the line it is most likely on.
  pairs.sort(([a, b], [c, d]) => Math.abs(a.at - b.at) - Math.abs(c.at - d.at));
  for (const [one, other] of pairs) {
    const [line, next] = [lineOf.get(one) ?? [], lineOf.get(other) ?? []];
    if (line !== next && canShare([...line, ...next])) {
      const joined = [...line, ...next];
      for (const edge of joined) {
        lineOf.set(edge, joined);
      }
    }
  }
  const spans = boxes.map((): [number, number] => [0, 0]);
  for (const [edge, line] of lineOf) {
    const stays = line.find((each) => each.held);
    const middle = line.reduce((sum, { at }) => sum + at, 0) / line.length;
    const span = spans[edge.box];
    if (span !== undefined) {
      span[edge.ends ? 1 : 0] = stays?.at ?? Math.round(middle * STEP) / STEP;
    }
  }
  return spans;
}

/**
 * `shapes`, each of one box or more, with the edges that nearly meet
 * brought together: to each other, and to those of `held`, which stay
 * where they are.
 */
export function alignShapes(
  shapes: readonly (readonly Box[])[],
  held: readonly Box[] = [],
): Box[][] {
  const boxes = [...held, ...shapes.flat()];
  const [across, down] = [lineUp(boxes, held.length, "x"), lineUp(boxes, held.length, "y")];
  const aligned = across.flatMap(([left, right], index): Box[] => {
    const [top, bottom] = down[index] ?? [0, 0];
    return index < held.length
      ? []
      : [{ x: left, y: top, width: right - left, height: bottom - top }];
  });
  let taken = 0;
  return shapes.map(({ length }) => {
    taken += length;
    return aligned.slice(taken - length, taken);
  });
}

const holds = (box: Box, x: number, y: number) =>
  x > box.x && x < box.x + box.width && y > box.y && y < box.y + box.height;

/** The places along one axis where any of `boxes` starts or ends, in order. */
function linesAlong(boxes: readonly Box[], axis: Axis): number[] {
  const places = boxes.flatMap((box) =>
    axis === "x" ? [box.x, box.x + box.width] : [box.y, box.y + box.height],
  );
  return [...new Set(places)].sort((a, b) => a - b);
}

/** The lines within `unit` between one of its `parts` and the next, as one path, each drawn once and none along the unit's own edge. */
export function dividersOf(unit: readonly Box[], parts: readonly (readonly Box[])[]): string {
  const all = [...unit, ...parts.flat()];
  const [xs, ys] = [linesAlong(all, "x"), linesAlong(all, "y")];
  /** The part at a place: −1 where the unit has none, undefined outside it. */
  const partAt = (x: number, y: number) =>
    unit.some((box) => holds(box, x, y))
      ? parts.findIndex((part) => part.some((box) => holds(box, x, y)))
      : undefined;
  const between = (one: number | undefined, other: number | undefined) =>
    one !== undefined && other !== undefined && one !== other;
  const spans = (lines: readonly number[]) =>
    lines.slice(1).map((end, index) => [lines[index] ?? end, end] as const);
  const [columns, rows] = [spans(xs), spans(ys)];
  /** The path of the stretches where `divided`, those end to end in one. */
  const draw = (
    stretches: readonly (readonly [number, number])[],
    divided: (middle: number) => boolean,
    start: (at: number) => string,
    end: (at: number) => string,
  ) => {
    let path = "";
    let last: number | undefined;
    for (const [from, to] of stretches) {
      if (divided((from + to) / 2)) {
        path += last === undefined ? start(from) : "";
        last = to;
      } else if (last !== undefined) {
        path += end(last);
        last = undefined;
      }
    }
    return last === undefined ? path : path + end(last);
  };
  const upright = columns.slice(1).map(([x, right], index) => {
    const left = columns[index]?.[0] ?? x;
    return draw(
      rows,
      (y) => between(partAt((left + x) / 2, y), partAt((x + right) / 2, y)),
      (y) => `M${tenths(x)} ${tenths(y)}`,
      (y) => `V${tenths(y)}`,
    );
  });
  const level = rows.slice(1).map(([y, bottom], index) => {
    const top = rows[index]?.[0] ?? y;
    return draw(
      columns,
      (x) => between(partAt(x, (top + y) / 2), partAt(x, (y + bottom) / 2)),
      (x) => `M${tenths(x)} ${tenths(y)}`,
      (x) => `H${tenths(x)}`,
    );
  });
  return [...upright, ...level].join("");
}
