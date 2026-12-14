import { describe, expect, it } from "vitest";
import { outlineOf, placeDie, span, type Turn } from "./silicon";

describe("placeDie", () => {
  const picture = { width: 100, height: 60 };
  const corner = span(0, 0, 10, 5);

  it("turns the picture clockwise, its top left corner going round", () => {
    const at = (turn: Turn) => placeDie(picture, turn, { x: 0, y: 0 }, 1).boxOf(corner);
    expect(at(0)).toEqual({ x: 0, y: 0, width: 10, height: 5 });
    expect(at(90)).toEqual({ x: 55, y: 0, width: 5, height: 10 });
    expect(at(180)).toEqual({ x: 90, y: 55, width: 10, height: 5 });
    expect(at(270)).toEqual({ x: 0, y: 90, width: 5, height: 10 });
  });

  it("puts the whole die where it was asked to be, at its scale", () => {
    expect(placeDie(picture, 270, { x: 7, y: 9 }, 2).box).toEqual({
      x: 7,
      y: 9,
      width: 120,
      height: 200,
    });
  });

  it("gives the transform that draws the picture's own paths there", () => {
    expect(placeDie(picture, 180, { x: 7, y: 9 }, 2).transform).toBe("matrix(-2 0 0 -2 207 129)");
  });
});

describe("outlineOf", () => {
  it("draws no line where two boxes meet", () => {
    const path = outlineOf([span(0, 0, 10, 10), span(10, 0, 20, 10)]);
    expect(path.match(/M/g)).toHaveLength(1);
    expect(path).not.toMatch(/10 10L10 0|10 0L10 10/);
  });

  it("draws boxes that stand apart each on its own", () => {
    expect(outlineOf([span(0, 0, 10, 10), span(20, 0, 30, 10)]).match(/Z/g)).toHaveLength(2);
  });
});
