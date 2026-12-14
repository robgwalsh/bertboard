import { describe, expect, it } from "vitest";
import { expectTidyChipPlan } from "../../test/chip-plan";
import { frameOf, idleChips } from "../../test/chips";
import { middle } from "../../test/floorplan";
import { frameTraffic } from "../../trace/traffic";
import { ppuDie, ppuGroups, type PpuBlock } from "./ppu";
import { PPU_BLOCKS, PPU_PLAN, PPU_UNITS } from "./ppu-floorplan";

const chips = idleChips();
const snapshot = frameOf([], chips);
const die = ppuDie({
  snapshot,
  traffic: frameTraffic(snapshot.events, snapshot.video),
  cycle: undefined,
  ppu: { ...chips.ppu, v: 0x7fff, t: 0x7fff, scanline: 261, dot: 340 },
});

/** What the view shows of the units that hold no registers: pictures. */
const PICTURES: Partial<Record<PpuBlock, string>> = { oam: "sprites", palette: "palettes" };

describe("the 2C02 opened", () => {
  it("draws every unit once", () => {
    expect([...PPU_BLOCKS].sort()).toEqual(Object.keys(PPU_UNITS).sort());
    expect(die.blocks.map((block) => block.id)).toEqual(PPU_BLOCKS);
  });

  it("keeps its die true and its units, parts and pins apart", async () => {
    await expectTidyChipPlan(PPU_PLAN, die);
  });

  it("draws the eight sprite units side by side, sprite 0 at the left", () => {
    for (const id of ["sprite-pixels", "sprite-attributes", "sprite-counters"]) {
      const xs = PPU_PLAN.parts.find((part) => part.id === id)?.boxes.map((box) => box.x) ?? [];
      expect(xs).toHaveLength(8);
      expect(xs).toEqual([...xs].sort((a, b) => a - b));
    }
  });

  it("is laid out as the die in its package is", () => {
    const at = (id: PpuBlock) => middle(PPU_UNITS[id]);
    const chip = middle(PPU_PLAN.chips[0]?.package.die ?? { x: 0, y: 0, width: 0, height: 0 });
    // Sprite memory at the bottom left, the sprite units at the top right, the background top left.
    expect(at("oam").x).toBeLessThan(chip.x);
    expect(at("oam").y).toBeGreaterThan(chip.y);
    expect(at("sprites").x).toBeGreaterThan(chip.x);
    expect(at("sprites").y).toBeLessThan(chip.y);
    expect(at("background").x).toBeLessThan(chip.x);
    expect(at("background").y).toBeLessThan(at("scroll").y);
    // The video generator at the bottom right, the palette above it.
    expect(at("video").x).toBeGreaterThan(at("evaluation").x);
    expect(at("palette").y).toBeLessThan(at("video").y);
  });

  it("shows with its parts only what their units have to show", () => {
    const groups = ppuGroups(chips.ppu);
    for (const part of PPU_PLAN.parts) {
      const unit = PPU_BLOCKS.find((id) => id === part.unit);
      const group = unit === "port" || unit === "scroll" ? groups[unit] : undefined;
      const names = [
        ...(group?.rows.map((row) => row.name) ?? []),
        ...(unit === undefined ? [] : [PICTURES[unit]]),
      ];
      for (const shown of part.shows) {
        expect(names, part.id).toContain(shown);
      }
    }
  });
});
