import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import {
  MESSAGE_COLUMNS,
  encodeCells,
  levelsAsm,
  msToTicks,
  parseLevels,
  playable,
  roundDownExceptions,
  wrapMessage,
} from "./levels";

const require = createRequire(import.meta.url);

/** The shooterland package's levels, as its simulation plays them. */
export function packageLevels(): ReturnType<typeof parseLevels> {
  const path = require.resolve("shooterland/assets/levels/levels.json");
  return parseLevels(JSON.parse(readFileSync(path, "utf8")));
}

describe("levels.s", () => {
  it("is generated from the package's levels", async () => {
    await expect(levelsAsm(packageLevels())).toMatchFileSnapshot(
      "../../../../games/shooterland/levels.s",
    );
  });

  it("holds worlds 1-5 and the 13 finished levels of world 6", () => {
    const levels = playable(packageLevels());
    expect(levels).toHaveLength(138);
    expect(levels.filter((l) => l.world === 6)).toHaveLength(13);
  });
});

describe("encodeCells", () => {
  it("packs runs of up to 8 equal cells", () => {
    const cells = [...Array<number>(160).fill(-1), 7, 7, 20, ...Array<number>(6).fill(-1)];
    const runs = encodeCells(cells);
    expect(runs.slice(-3)).toEqual([(1 << 5) | 7, 20, (5 << 5) | 31]);
    expect(runs.slice(0, 20).every((b) => b === ((7 << 5) | 31))).toBe(true);
  });

  it("refuses tiles a level file never holds", () => {
    expect(() => encodeCells(Array<number>(169).fill(0))).toThrow(/tile 0/);
  });
});

describe("wrapMessage", () => {
  it("breaks at spaces within the page and keeps the message's own breaks", () => {
    const lines = wrapMessage("one two three four five six seven eight\nnine");
    expect(lines.every((l) => l.length <= MESSAGE_COLUMNS)).toBe(true);
    expect(lines).toEqual(["one two three four five six", "seven eight", "nine"]);
  });
});

describe("msToTicks", () => {
  it("matches the integer formula except at the listed halves", () => {
    const exceptions = new Set(roundDownExceptions());
    for (let ms = 1000; ms <= 0xffff; ms++) {
      const integer = Math.floor((3 * ms + 25) / 50);
      expect(msToTicks(ms)).toBe(exceptions.has(ms) ? integer - 1 : integer);
    }
  });
});
