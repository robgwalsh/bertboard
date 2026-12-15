import { describe, expect, it } from "vitest";
import { span } from "./silicon";
import { alignShapes, dividersOf } from "./tidy";

describe("alignShapes", () => {
  it("brings edges that nearly meet to one line between them", () => {
    expect(alignShapes([[span(0, 0, 100, 100)], [span(104, 0, 200, 100)]])).toEqual([
      [span(0, 0, 102, 100)],
      [span(102, 0, 200, 100)],
    ]);
  });

  it("parts boxes that overlap a little", () => {
    expect(alignShapes([[span(0, 0, 100, 100)], [span(96, 2, 200, 98)]])).toEqual([
      [span(0, 1, 98, 99)],
      [span(98, 1, 200, 99)],
    ]);
  });

  it("leaves alone edges that are far apart, or whose boxes are", () => {
    const shapes = [[span(0, 0, 100, 100)], [span(130, 0, 200, 100)], [span(104, 300, 200, 400)]];
    expect(alignShapes(shapes)).toEqual(shapes);
  });

  it("moves others to what is held, and gives back only them", () => {
    expect(alignShapes([[span(3, 4, 50, 97)]], [span(0, 0, 100, 100)])).toEqual([
      [span(0, 0, 50, 100)],
    ]);
  });

  it("never flattens a small box between two large ones", () => {
    const [, small] = alignShapes([
      [span(0, 0, 100, 100)],
      [span(101, 0, 107, 100)],
      [span(108, 0, 200, 100)],
    ]);
    expect(small?.[0]?.width).toBeGreaterThan(4);
  });
});

describe("dividersOf", () => {
  const unit = [span(0, 0, 30, 20)];

  it("draws the line between two parts once, and none along the unit's edge", () => {
    expect(dividersOf(unit, [[span(0, 0, 10, 20)], [span(10, 0, 30, 20)]])).toBe("M10 0V20");
  });

  it("draws a part's edges where the rest of the unit has no part", () => {
    expect(dividersOf(unit, [[span(0, 0, 10, 10)]])).toBe("M10 0V10M0 10H10");
  });

  it("draws none between the pieces of one part", () => {
    expect(dividersOf(unit, [[span(0, 0, 10, 20), span(10, 0, 30, 20)]])).toBe("");
  });
});
