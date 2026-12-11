import { describe, expect, it } from "vitest";
import { busyChips, frameOf } from "../../test/chips";
import { expectTidyFloorPlan, inside, middle } from "../../test/floorplan";
import { cpuDie } from "./cpu";
import { BLOCK_BOXES, CORE, CORE_BLOCKS, CPU_BLOCKS, CPU_PLAN } from "./cpu-floorplan";
import type { Side } from "./floorplan";

const PADS = CPU_PLAN.pads;

/** The die with every channel busy, so its lines are as long as they get. */
function busyDie() {
  return cpuDie({ snapshot: frameOf([]), cycle: undefined, chips: busyChips(), opcodes: [] });
}

describe("the 2A03's floor plan", () => {
  it("draws every unit once", () => {
    expect(new Set(CPU_BLOCKS).size).toBe(CPU_BLOCKS.length);
    expect([...CPU_BLOCKS].sort()).toEqual(Object.keys(BLOCK_BOXES).sort());
  });

  it("keeps its units, regions, pads and words apart", () => {
    expectTidyFloorPlan(CPU_PLAN, busyDie());
  });

  it("puts the 6502's units in its corner, and its signals along the corner's top", () => {
    for (const id of CORE_BLOCKS) {
      expect(inside(BLOCK_BOXES[id], CORE), id).toBe(true);
    }
    for (const signal of CPU_PLAN.marks) {
      expect(signal.y).toBeLessThan(CORE.y + 20);
    }
  });

  it("has the 2A03's 40 pads, ten to a side", () => {
    expect(PADS).toHaveLength(40);
    for (const side of ["top", "right", "bottom", "left"] satisfies Side[]) {
      expect(PADS.filter((pad) => pad.side === side)).toHaveLength(10);
    }
  });

  it("draws each pulse channel's sweep unit inside it", () => {
    const [left, right] = CPU_PLAN.parts;
    expect(left !== undefined && inside(left, BLOCK_BOXES.pulse2)).toBe(true);
    expect(right !== undefined && inside(right, BLOCK_BOXES.pulse1)).toBe(true);
  });

  it("lays the 2A03 out as the die has it", () => {
    const at = (id: keyof typeof BLOCK_BOXES) => middle(BLOCK_BOXES[id]);
    const dieMiddle = middle({ x: 0, y: 0, width: CPU_PLAN.width, height: CPU_PLAN.height });
    // The 6502 in the bottom right, the pulse channels along the top, pulse 2 on the left.
    expect(middle(CORE).x).toBeGreaterThan(dieMiddle.x);
    expect(middle(CORE).y).toBeGreaterThan(dieMiddle.y);
    expect(at("pulse2").x).toBeLessThan(at("pulse1").x);
    expect(at("pulse1").y).toBeLessThan(dieMiddle.y);
    // Triangle above noise, the length counters below both, the DMA column right of them.
    expect(at("triangle").y).toBeLessThan(at("noise").y);
    expect(at("noise").y).toBeLessThan(at("length").y);
    expect(at("sprite-dma").y).toBeLessThan(at("sample-dma").y);
    expect(at("sprite-dma").x).toBeGreaterThan(at("dmc").x);
    // Inside the 6502: interrupts and PLA at the top, random logic and flags, then the datapath.
    expect(at("decode").y).toBeLessThan(at("flags").y);
    expect(at("flags").y).toBeLessThan(at("alu").y);
    const datapath = ["address", "index", "alu", "accumulator", "pc", "data"] as const;
    const xs = datapath.map((id) => at(id).x);
    expect(xs).toEqual([...xs].sort((a, b) => a - b));
    // The pads in their order around the die.
    const names = (side: Side) =>
      PADS.filter((pad) => pad.side === side)
        .sort((a, b) => (side === "top" || side === "bottom" ? a.x - b.x : a.y - b.y))
        .map((pad) => pad.name);
    expect(names("top")).toEqual([
      "A1",
      "A0",
      "/RST",
      "SND2",
      "SND1",
      "VCC",
      "OUT0",
      "OUT1",
      "OUT2",
      "/JOY1",
    ]);
    expect(names("right")).toEqual([
      "/JOY2",
      "R/W",
      "/NMI",
      "/IRQ",
      "M2",
      "DEBUG",
      "CLK",
      "D0",
      "D1",
      "D2",
    ]);
  });
});
