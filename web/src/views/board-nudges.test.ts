import { readFileSync, writeFileSync } from "node:fs";
import { it } from "vitest";
import type { Box } from "./dies/die";
import { PCB, TRACED_PASSIVES, fixedBoxes, overlaps } from "./motherboard";
import { passiveBox, type Passive } from "./traced-board";

/**
 * Not a test of its own: with BOARD_NUDGES set, works out the smallest moves
 * that put every small part clear of everything fixed and of each other,
 * and writes them into motherboard.ts's NUDGES. Run it after any change to
 * the layout or the tracing, then Prettier, then the board's tests.
 */
const RUN = process.env["BOARD_NUDGES"] !== undefined;

/** The furthest a part is moved, in the drawing's units, across or down. */
const REACH = 30;
const SOURCE = new URL("./motherboard.ts", import.meta.url);

const within = (inner: Box, outer: Box) =>
  inner.x >= outer.x &&
  inner.y >= outer.y &&
  inner.x + inner.width <= outer.x + outer.width &&
  inner.y + inner.height <= outer.y + outer.height;

const quoted = (key: string) => (/^[A-Za-z_]\w*$/.test(key) ? key : JSON.stringify(key));

it.runIf(RUN)("writes the small parts' nudges", () => {
  const fixed = fixedBoxes();
  const placed: Box[] = [];
  const nudges: string[] = [];
  const stuck: string[] = [];
  const moves: { dx: number; dy: number }[] = [];
  for (let dx = -REACH; dx <= REACH; dx++) {
    for (let dy = -REACH; dy <= REACH; dy++) {
      moves.push({ dx, dy });
    }
  }
  moves.sort((a, b) => Math.hypot(a.dx, a.dy) - Math.hypot(b.dx, b.dy));
  for (const { key, passive } of TRACED_PASSIVES) {
    const at = ({ dx, dy }: { dx: number; dy: number }): Passive => ({
      ...passive,
      x: passive.x + dx,
      y: passive.y + dy,
    });
    const best = moves.find((move) => {
      const box = passiveBox(at(move));
      return (
        within(box, PCB) &&
        !fixed.some((other) => overlaps(other, box)) &&
        !placed.some((other) => overlaps(other, box))
      );
    });
    if (best === undefined) {
      stuck.push(key);
      continue;
    }
    placed.push(passiveBox(at(best)));
    if (best.dx !== 0 || best.dy !== 0) {
      nudges.push(`  ${quoted(key)}: [${String(best.dx)}, ${String(best.dy)}],`);
    }
  }
  if (stuck.length > 0) {
    throw new Error(`no room within ${String(REACH)} units for ${stuck.join(", ")}`);
  }
  const rows = nudges.length > 0 ? `\n${nudges.join("\n")}\n` : "";
  const table = `const NUDGES: Readonly<Record<string, Point>> = {${rows}};`;
  const source = readFileSync(SOURCE, "utf8").replace(
    /const NUDGES: Readonly<Record<string, Point>> = \{[^}]*\};/,
    table,
  );
  writeFileSync(SOURCE, source);
});
