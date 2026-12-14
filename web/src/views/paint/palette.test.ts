import { describe, expect, it } from "vitest";
import { NONE, PAINTS, PALETTE, cssOf, parsePalette } from "./palette";

describe("the reading's palette", () => {
  it("has black for what is not traced, then the colours to paint with", () => {
    expect(PALETTE.map((colour) => colour.name)).toEqual(["none", "bare", "copper", "metal"]);
    expect(PALETTE[NONE]?.rgb).toEqual([0, 0, 0]);
    expect(PAINTS).toEqual([1, 2, 3]);
  });

  it("writes a colour as CSS", () => {
    expect(PALETTE.map(cssOf)).toEqual(["#000000", "#14462e", "#56965c", "#b4bebe"]);
  });

  it("refuses a palette it cannot read", () => {
    expect(() => parsePalette("[]")).toThrow("a palette is");
    expect(() => parsePalette('{"colours":[{"name":"a","label":"A","rgb":[0,0,256]}]}')).toThrow(
      "a colour is",
    );
  });
});
