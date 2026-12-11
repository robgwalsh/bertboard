import { describe, expect, it } from "vitest";
import { SPEEDS, faster, slower, speedLabel, speedWords } from "./speed";

describe("speed", () => {
  it("steps from rewind ×4 to fast forward ×4, and stops at the ends", () => {
    expect(slower(1)).toBe(-1);
    expect(slower(-2)).toBe(-4);
    expect(slower(-4)).toBe(-4);
    expect(faster(-1)).toBe(1);
    expect(faster(2)).toBe(4);
    expect(faster(4)).toBe(4);
    expect(SPEEDS.map((speed) => faster(slower(speed)))).toEqual([-2, -2, -1, 1, 2, 4]);
  });

  it("prints the speed and says it in words", () => {
    expect(SPEEDS.map(speedLabel)).toEqual(["−4×", "−2×", "−1×", "1×", "2×", "4×"]);
    expect(speedWords(1)).toBe("normal speed");
    expect(speedWords(-2)).toBe("rewinding at 2 times");
    expect(speedWords(4)).toBe("fast forward at 4 times");
  });
});
