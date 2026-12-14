import { describe, expect, it } from "vitest";
import { AccessKind } from "../../trace/events";
import { CHIP_PINS } from "../netlist/nes-cpu-07";
import type { CycleAt } from "./die";
import { cpuLevels, ppuLevels, type Levels } from "./runs";

const cycle = (addr: number, data: number, kind: AccessKind = AccessKind.Read): CycleAt => ({
  index: 0,
  addr,
  data,
  kind,
  scanline: 0,
  dot: 0,
  rendering: true,
  instruction: undefined,
});

/** The names of the pins that are high. */
function high(levels: Levels, chip: "U5" | "U6"): string[] {
  return [...levels].filter(([, up]) => up).map(([pin]) => CHIP_PINS[chip][pin - 1] ?? "?");
}

describe("the levels on the pins", () => {
  it("shows the CPU's address, data and R/W, each on the pin that carries it", () => {
    expect(high(cpuLevels(cycle(0x8003, 0x81)), "U6").sort()).toEqual(
      ["A0", "A1", "A15", "D0", "D7", "R/W"].sort(),
    );
    expect(high(cpuLevels(cycle(0x0010, 0, AccessKind.Write)), "U6")).toEqual(["A4"]);
  });

  it("says nothing of the data pins when the CPU reads the APU's status, which stays inside", () => {
    const pins = [...cpuLevels(cycle(0x4015, 0xff)).keys()];
    expect(pins.some((pin) => CHIP_PINS.U6[pin - 1]?.startsWith("D") === true)).toBe(false);
  });

  it("shows the PPU's side of the bus only when it was addressed", () => {
    expect([...ppuLevels(cycle(0x8003, 0x81)).keys()]).toEqual([13]);
    const levels = ppuLevels(cycle(0x2006, 0x21, AccessKind.Write));
    expect(levels.get(13)).toBe(false);
    expect(high(levels, "U5").sort()).toEqual(["A1", "A2", "D0", "D5"].sort());
  });
});
