import { describe, expect, it } from "vitest";
import { chipOf, viewName, viewOf } from "./hardware-zoom";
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
});
