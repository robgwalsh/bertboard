import { describe, expect, it } from "vitest";
import { frameOf, idleChips } from "../../test/chips";
import { expectTidyFloorPlan, inside, middle } from "../../test/floorplan";
import { frameTraffic } from "../../trace/traffic";
import type { Side } from "./floorplan";
import { ppuDie } from "./ppu";
import { PPU_BLOCKS, PPU_BOXES, PPU_PLAN } from "./ppu-floorplan";

const chips = idleChips();
const snapshot = frameOf([], chips);
const die = ppuDie({
  snapshot,
  traffic: frameTraffic(snapshot.events, snapshot.video),
  cycle: undefined,
  // A busy line: as many sprites and as long a scroll as the lines get.
  ppu: { ...chips.ppu, v: 0x7fff, t: 0x7fff, scanline: 261, dot: 340 },
});

describe("the 2C02's floor plan", () => {
  it("draws every unit once", () => {
    expect([...PPU_BLOCKS].sort()).toEqual(Object.keys(PPU_BOXES).sort());
    expect(die.blocks.map((block) => block.id)).toEqual(PPU_BLOCKS);
  });

  it("keeps its units, regions, parts, pads and words apart", () => {
    expectTidyFloorPlan(PPU_PLAN, die);
  });

  it("has the 2C02's 40 pads, ten to a side", () => {
    expect(PPU_PLAN.pads).toHaveLength(40);
    for (const side of ["top", "right", "bottom", "left"] satisfies Side[]) {
      expect(PPU_PLAN.pads.filter((pad) => pad.side === side)).toHaveLength(10);
    }
  });

  it("draws the eight sprite units side by side, sprite 0 at the left", () => {
    const units = PPU_PLAN.parts.filter((part) => part.label.startsWith("sprite "));
    expect(units.map((part) => part.label)).toEqual(
      Array.from({ length: 8 }, (_, n) => `sprite ${String(n)}`),
    );
    const xs = units.map((part) => part.x);
    expect(xs).toEqual([...xs].sort((a, b) => a - b));
    for (const unit of units) {
      expect(inside(unit, PPU_BOXES.sprites)).toBe(true);
    }
  });

  it("lays the 2C02 out as the die has it", () => {
    const at = (id: keyof typeof PPU_BOXES) => middle(PPU_BOXES[id]);
    const dieMiddle = middle({ x: 0, y: 0, width: PPU_PLAN.width, height: PPU_PLAN.height });
    // OAM in the top right, the sprite units bottom left, the background bottom right.
    expect(at("oam").x).toBeGreaterThan(dieMiddle.x);
    expect(at("oam").y).toBeLessThan(dieMiddle.y);
    expect(at("sprites").x).toBeLessThan(dieMiddle.x);
    expect(at("sprites").y).toBeGreaterThan(dieMiddle.y);
    expect(at("background").x).toBeGreaterThan(dieMiddle.x);
    expect(at("scroll").y).toBeLessThan(at("background").y);
    // The video generator down the left edge, the palette below it, the multiplexer beside.
    expect(at("video").x).toBeLessThan(at("port").x);
    expect(at("palette").y).toBeGreaterThan(at("video").y);
    expect(at("mux").y).toBeGreaterThan(at("evaluation").y);
    const names = (side: Side) =>
      PPU_PLAN.pads
        .filter((pad) => pad.side === side)
        .sort((a, b) => (side === "top" || side === "bottom" ? a.x - b.x : a.y - b.y))
        .map((pad) => pad.name);
    expect(names("top")).toEqual(["EXT1", "EXT0", "/CE", "A0", "A1", "A2", "D7", "D6", "D5", "D4"]);
    expect(names("left")).toEqual([
      "EXT2",
      "EXT3",
      "CLK",
      "/INT",
      "GND",
      "VID",
      "/RST",
      "/WR",
      "/RD",
      "A13",
    ]);
  });
});
