import { describe, expect, it } from "vitest";
import { SILKSCREEN, canDraw, parseFont, textLines, textWidth } from "./stroke-font";

describe("the silkscreen font", () => {
  it("draws the digits, the capitals and the signs boards print", () => {
    for (const character of "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ.,:'-+/()μ ") {
      expect(canDraw(character), character).toBe(true);
    }
  });

  it("keeps every glyph's strokes in its cell", () => {
    for (const [character, strokes] of SILKSCREEN.glyphs) {
      for (const [x, y] of strokes.flat()) {
        expect(x, character).toBeGreaterThanOrEqual(-0.05);
        expect(x, character).toBeLessThanOrEqual(SILKSCREEN.width + 0.05);
        expect(y, character).toBeGreaterThanOrEqual(-0.05);
        expect(y, character).toBeLessThanOrEqual(1.3);
      }
    }
  });
});

describe("parseFont", () => {
  it("samples arcs every arcStep degrees, ends included", () => {
    const font = parseFont(
      JSON.stringify({
        advance: 1,
        width: 1,
        arcStep: 90,
        glyphs: { o: [[{ arc: [0, 0, 1, 1, 0, 180] }]] },
      }),
    );
    const points = font.glyphs.get("o")?.[0] ?? [];
    expect(points).toHaveLength(3);
    expect(points[0]?.[0]).toBeCloseTo(1);
    expect(points[1]?.[1]).toBeCloseTo(1);
    expect(points[2]?.[0]).toBeCloseTo(-1);
  });

  it("refuses what it cannot read", () => {
    expect(() => parseFont("[]")).toThrow();
    expect(() =>
      parseFont(JSON.stringify({ advance: 1, width: 1, arcStep: 10, glyphs: { a: [[["x"]]] } })),
    ).toThrow();
  });
});

describe("textLines", () => {
  const font = parseFont(
    JSON.stringify({
      advance: 1,
      width: 0.5,
      arcStep: 10,
      glyphs: {
        i: [
          [
            [0, 0],
            [0, 1],
          ],
        ],
      },
    }),
  );

  it("centres the text on its place, capitals as tall as asked", () => {
    expect(textWidth("ii", 1, font)).toBe(1.5);
    // Two cells, 1.5 capital heights wide in all: the first stroke at -0.75, the second at 0.25.
    expect(textLines("ii", { at: [10, 20], size: 2, angle: 0 }, font)).toEqual([
      [
        [8.5, 19],
        [8.5, 21],
      ],
      [
        [10.5, 19],
        [10.5, 21],
      ],
    ]);
  });

  it("turns the text about its middle, clockwise", () => {
    const [line] = textLines("i", { at: [0, 0], size: 2, angle: 90 }, font);
    // Its one stroke ran down the cell's left edge; turned, it runs right to left along the top.
    expect(line?.[0]?.[0]).toBeCloseTo(1);
    expect(line?.[0]?.[1]).toBeCloseTo(-0.5);
    expect(line?.[1]?.[0]).toBeCloseTo(-1);
    expect(line?.[1]?.[1]).toBeCloseTo(-0.5);
  });

  it("leaves a gap for a character it has no glyph for", () => {
    expect(textLines("?", { at: [0, 0], size: 1, angle: 0 }, font)).toEqual([]);
  });
});
