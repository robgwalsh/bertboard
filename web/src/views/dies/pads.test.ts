import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CPU_PADS } from "./cpu-floorplan";
import { PPU_PADS } from "./ppu-floorplan";

/** The pads of a die as its tracing has them (`scripts/dies/`). */
function tracedPads(die: string): unknown {
  const file = new URL(`../../../../scripts/dies/${die}.json`, import.meta.url);
  const config = JSON.parse(readFileSync(file, "utf8")) as { pads: { places: unknown } };
  return config.pads.places;
}

describe("the bond pads", () => {
  it("are where the tracing has the CPU's", () => {
    expect(CPU_PADS).toEqual(tracedPads("rp2a03g"));
  });

  it("are where the tracing has the PPU's", () => {
    expect(PPU_PADS).toEqual(tracedPads("rp2c02g"));
  });
});
