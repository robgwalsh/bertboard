import { describe, expect, it } from "vitest";
import type { ControllerFrame } from "../controller-model";
import { shiftCells, shiftsSinceStrobe } from "./pad";

const FRAME: ControllerFrame = {
  strobes: [1, 2],
  ports: [
    {
      reads: [0, 1, 2].map((n) => ({
        index: 10 + n,
        strobe: 2,
        bit: 0,
        intended: n,
        reported: n,
      })),
      lost: [],
    },
    { reads: [], lost: [] },
  ],
};

describe("a controller's shift register", () => {
  it("counts the shifts since the last strobe", () => {
    expect(shiftsSinceStrobe(FRAME, 0, 0)).toBeUndefined();
    expect(shiftsSinceStrobe(FRAME, 0, 5)).toBe(0);
    expect(shiftsSinceStrobe(FRAME, 0, 11)).toBe(2);
    expect(shiftsSinceStrobe(FRAME, 1, 11)).toBe(0);
  });

  it("names the button each stage holds, and the ones behind them", () => {
    const cells = shiftCells(0b1110_0001, 3);
    expect(cells.map((cell) => cell.holds)).toEqual([
      "Start",
      "Up",
      "Down",
      "Left",
      "Right",
      "filler",
      "filler",
      "filler",
    ]);
    expect(cells.map((cell) => cell.bit)).toEqual([1, 0, 0, 0, 0, 1, 1, 1]);
  });
});
