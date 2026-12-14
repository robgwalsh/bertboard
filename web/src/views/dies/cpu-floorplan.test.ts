import { describe, expect, it } from "vitest";
import { expectTidyChipPlan } from "../../test/chip-plan";
import { busyChips, frameOf } from "../../test/chips";
import { inside, middle } from "../../test/floorplan";
import { cpuDie, cpuGroups } from "./cpu";
import { CORE, CORE_BLOCKS, CPU_BLOCKS, CPU_PLAN, CPU_UNITS, type CpuBlock } from "./cpu-floorplan";

const at = (id: CpuBlock) => middle(CPU_UNITS[id]);

describe("the 2A03 opened", () => {
  it("draws every unit once", () => {
    expect(new Set(CPU_BLOCKS).size).toBe(CPU_BLOCKS.length);
    expect([...CPU_BLOCKS].sort()).toEqual(Object.keys(CPU_UNITS).sort());
  });

  it("keeps its die true and its units, parts and pins apart", async () => {
    await expectTidyChipPlan(
      CPU_PLAN,
      cpuDie({ snapshot: frameOf([]), cycle: undefined, chips: busyChips(), opcodes: [] }),
    );
  });

  it("puts the 6502's units in its corner", () => {
    for (const id of CORE_BLOCKS) {
      expect(inside(CPU_UNITS[id], CORE), id).toBe(true);
    }
  });

  it("is laid out as the die in its package is", () => {
    const [chip] = CPU_PLAN.chips;
    const die = middle(chip?.package.die ?? CORE);
    // The 6502 at the top right, the pulse channels down the left, pulse 1 above.
    expect(middle(CORE).x).toBeGreaterThan(die.x);
    expect(middle(CORE).y).toBeLessThan(die.y);
    expect(at("pulse1").x).toBeLessThan(die.x);
    expect(at("pulse1").y).toBeLessThan(at("pulse2").y);
    // Inside the 6502: the decoder at the left, then the flags, then the datapath.
    expect(at("decode").x).toBeLessThan(at("flags").x);
    expect(at("flags").x).toBeLessThan(at("alu").x);
    const datapath = ["data", "pc", "accumulator", "alu", "index", "address"] as const;
    const ys = datapath.map((id) => at(id).y);
    expect(ys).toEqual([...ys].sort((a, b) => a - b));
  });

  it("has pin 1 at the bottom left and pin 40 above it, as on the mainboard", () => {
    const pins = CPU_PLAN.chips[0]?.package.pins ?? [];
    const [first, last] = [pins[0], pins[39]];
    expect(first?.below).toBe(true);
    expect(last?.below).toBe(false);
    expect(first?.pin.x).toBe(last?.pin.x);
    expect(CPU_PLAN.chips[0]?.pinNames[0]).toBe("AD1");
  });

  it("names only registers that its parts' units have", () => {
    const groups = cpuGroups(
      { snapshot: frameOf([]), cycle: undefined, chips: busyChips(), opcodes: [] },
      () => undefined,
    );
    for (const part of CPU_PLAN.parts) {
      const unit = CPU_BLOCKS.find((id) => id === part.unit);
      const names = unit === undefined ? [] : (groups[unit]?.rows.map((row) => row.name) ?? []);
      for (const register of part.shows) {
        expect(names, part.id).toContain(register);
      }
    }
  });
});
