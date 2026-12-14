import { describe, expect, it } from "vitest";
import { inside, overlaps } from "../../test/floorplan";
import { span } from "./silicon";
import { coverOf, nameClearOf, steady, wordsFor } from "./words";

describe("wordsFor", () => {
  it("leaves out a name its place has no room for, until it is zoomed in on", () => {
    const box = span(0, 0, 40, 12);
    expect(wordsFor(box, "envelope", [], 0.5)).toBeUndefined();
    expect(wordsFor(box, "envelope", [], 4)?.title.text).toBe("envelope");
  });

  it("holds its size on the screen however far in the drawing is zoomed", () => {
    const box = span(0, 0, 400, 400);
    const size = (px: number) => (wordsFor(box, "ALU", [], px)?.title.size ?? 0) * px;
    expect(size(1)).toBeCloseTo(size(8));
  });

  it("shows as many lines as fit, the first ones first", () => {
    const lines = ["one", "two", "three"];
    const shown = (height: number) =>
      wordsFor(span(0, 0, 200, height), "Unit", lines, 1)?.lines.map((line) => line.text);
    expect(shown(24)).toEqual([]);
    expect(shown(56)).toEqual(["one", "two"]);
    expect(shown(200)).toEqual(lines);
  });

  it("runs a long name up a tall, narrow place, inside it", () => {
    const box = span(100, 100, 120, 300);
    const words = wordsFor(box, "control logic", [], 1);
    expect(words?.turned).toEqual({ x: 100, y: 300 });
    expect(words !== undefined && inside(coverOf(words), box)).toBe(true);
  });
});

describe("nameClearOf", () => {
  it("moves a name out from under what covers its place's corner", () => {
    const box = span(0, 0, 200, 60);
    const taken = span(0, 0, 90, 60);
    const words = nameClearOf(box, "shifter", [taken], 1);
    expect(words).toBeDefined();
    expect(words !== undefined && overlaps(coverOf(words), taken)).toBe(false);
  });

  it("leaves the name out when there is no clear room for it", () => {
    const box = span(0, 0, 200, 60);
    expect(nameClearOf(box, "shifter", [box], 1)).toBeUndefined();
  });
});

describe("steady", () => {
  it("changes only now and then as a drawing is zoomed", () => {
    expect(steady(1.01)).toBe(steady(1.1));
    expect(steady(2)).toBe(2);
    expect(steady(0)).toBe(0);
  });
});
