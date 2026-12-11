import { describe, expect, it } from "vitest";
import { busyChips, frameOf } from "../../test/chips";
import { expectTidyFloorPlan, inside, middle } from "../../test/floorplan";
import { apuDie } from "./apu";
import { APU_BLOCKS, APU_BOXES, APU_PLAN } from "./apu-floorplan";

const busy = busyChips();
const die = apuDie({ snapshot: frameOf([], busy), cycle: undefined, apu: busy.apu });

describe("the APU's corner of the 2A03", () => {
  it("draws every unit once", () => {
    expect([...APU_BLOCKS].sort()).toEqual(Object.keys(APU_BOXES).sort());
    expect(die.blocks.map((block) => block.id)).toEqual(APU_BLOCKS);
  });

  it("keeps its units, regions, parts, pads and words apart", () => {
    expectTidyFloorPlan(APU_PLAN, die);
  });

  it("draws the parts of the die's channels inside them", () => {
    const partsOf = (id: keyof typeof APU_BOXES) =>
      APU_PLAN.parts.filter((part) => inside(part, APU_BOXES[id])).map((part) => part.label);
    expect(partsOf("pulse2")).toEqual([
      "envelope",
      "timer",
      "sweep adders",
      "$4005",
      "output",
      "duty",
    ]);
    expect(partsOf("noise")).toContain("LFSR");
    expect(partsOf("length")).toEqual(["noise", "triangle", "pulse 2", "pulse 1", "lookup"]);
  });

  it("lays the APU out as the die has it", () => {
    const at = (id: keyof typeof APU_BOXES) => middle(APU_BOXES[id]);
    // The pulses across the top, pulse 2 first, mirror images: each sweep on the inner side.
    expect(at("pulse2").x).toBeLessThan(at("pulse1").x);
    expect(at("pulse1").x).toBeLessThan(at("frame-counter").x);
    const sweeps = APU_PLAN.parts.filter((part) => part.label === "sweep adders");
    const [left, right] = sweeps.map((sweep) => middle(sweep).x);
    expect(left !== undefined && left > at("pulse2").x).toBe(true);
    expect(right !== undefined && right < at("pulse1").x).toBe(true);
    // Triangle over noise, the DMC beside them, the length counters along the bottom.
    expect(at("triangle").y).toBeLessThan(at("noise").y);
    expect(at("dmc").x).toBeGreaterThan(at("noise").x);
    expect(at("length").y).toBeGreaterThan(at("noise").y);
    expect(at("pulse1").y).toBeLessThan(at("triangle").y);
    const top = APU_PLAN.pads
      .filter((pad) => pad.side === "top")
      .sort((a, b) => a.x - b.x)
      .map((pad) => pad.name);
    expect(top).toEqual(["A1", "A0", "/RST", "SND2", "SND1", "VCC", "OUT0"]);
  });
});
