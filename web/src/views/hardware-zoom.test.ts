import { describe, expect, it } from "vitest";
import { chipOf, viewName, viewOf, zoomStart } from "./hardware-zoom";
import type { Chip } from "./xray-model";

const CHIPS: readonly Chip[] = [
  "cpu",
  "ppu",
  "prg",
  "chr",
  "mapper",
  "wram",
  "vram",
  "decoder",
  "latch",
  "pad1",
  "pad2",
];

describe("hardware zoom", () => {
  it("opens every part of the board, and finds the part again when it closes", () => {
    for (const chip of CHIPS) {
      expect(chipOf(viewOf(chip))).toBe(chip);
    }
  });

  it("shares one view among the cartridge's parts and among the glue chips", () => {
    expect(viewOf("mapper")).toEqual({ kind: "cartridge", focus: "mapper" });
    expect(viewName(viewOf("chr"))).toBe("Cartridge");
    expect(viewName(viewOf("latch"))).toBe("Glue logic");
    expect(viewName(viewOf("pad2"))).toBe("Controller 2");
  });

  it("starts a view on the rectangle it grows out of", () => {
    expect(zoomStart({ x: 206, y: 50, width: 412, height: 25 }, 824, 100)).toEqual({
      x: 0.25,
      y: 0.5,
      scaleX: 0.5,
      scaleY: 0.25,
    });
  });
});
