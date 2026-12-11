import { describe, expect, it } from "vitest";
import { BIG_STEP, EDGE, STEP, keepInside, nudged } from "./tool-window";

const VIEWPORT = { width: 1000, height: 800 };
const SIZE = { width: 300, height: 400 };

describe("keepInside", () => {
  it("leaves a window that is inside where it was put", () => {
    expect(keepInside({ x: 200, y: 100 }, SIZE, VIEWPORT)).toEqual({ x: 200, y: 100 });
  });

  it("keeps a window off the viewport's edges", () => {
    expect(keepInside({ x: -50, y: -20 }, SIZE, VIEWPORT)).toEqual({ x: EDGE, y: EDGE });
    expect(keepInside({ x: 900, y: 700 }, SIZE, VIEWPORT)).toEqual({
      x: 1000 - 300 - EDGE,
      y: 800 - 400 - EDGE,
    });
  });

  it("keeps the title bar of a window larger than the viewport in view", () => {
    const tall = { width: 300, height: 1200 };
    expect(keepInside({ x: 100, y: 300 }, tall, VIEWPORT)).toEqual({ x: 100, y: EDGE });
    expect(keepInside({ x: 100, y: -300 }, tall, VIEWPORT)).toEqual({ x: 100, y: EDGE });
  });
});

describe("nudged", () => {
  it("moves a step for each arrow, and further with Shift", () => {
    const at = { x: 100, y: 100 };
    expect(nudged(at, "ArrowLeft", false)).toEqual({ x: 100 - STEP, y: 100 });
    expect(nudged(at, "ArrowRight", false)).toEqual({ x: 100 + STEP, y: 100 });
    expect(nudged(at, "ArrowUp", true)).toEqual({ x: 100, y: 100 - BIG_STEP });
    expect(nudged(at, "ArrowDown", true)).toEqual({ x: 100, y: 100 + BIG_STEP });
  });

  it("ignores other keys", () => {
    expect(nudged({ x: 0, y: 0 }, "Enter", false)).toBeUndefined();
  });
});
