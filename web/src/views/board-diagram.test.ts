import { describe, expect, it } from "vitest";
import { BOARD_ENTRIES, entryById } from "../boards/catalogue";
import type { BoardDiagram } from "../boards/types";
import {
  DIAGRAM_HEIGHT,
  DIAGRAM_WIDTH,
  layoutBoard,
  mapSegments,
  partsOfWindow,
  switchedRanges,
} from "./board-diagram";
import type { Box } from "./dies/die";

function overlap(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

function inside(inner: Box, outer: Box): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  );
}

function diagramOf(id: string): BoardDiagram {
  const entry = entryById(id);
  if (entry === undefined) {
    throw new Error(`no entry ${id}`);
  }
  return entry.diagram;
}

describe("layoutBoard", () => {
  it("places every part of every board on the board, none on another", () => {
    for (const { id, diagram } of BOARD_ENTRIES) {
      const layout = layoutBoard(diagram);
      expect(layout.chips, id).toHaveLength(diagram.chips.length);
      for (const [index, chip] of layout.chips.entries()) {
        expect(inside(chip, layout.board), `${id}: ${chip.chip.label}`).toBe(true);
        for (const other of layout.chips.slice(index + 1)) {
          expect(overlap(chip, other), `${id}: ${chip.chip.label}, ${other.chip.label}`).toBe(
            false,
          );
        }
      }
      expect(inside(layout.tab, { x: 0, y: 0, width: DIAGRAM_WIDTH, height: DIAGRAM_HEIGHT })).toBe(
        true,
      );
    }
  });

  it("gives the connector a finger for each pin on a side", () => {
    expect(layoutBoard(diagramOf("nrom")).fingers).toHaveLength(36);
    expect(layoutBoard(diagramOf("konami-vrc6")).fingers).toHaveLength(30);
  });

  it("runs a trace for each signal the banking chip taps, and bank lines where banks switch", () => {
    const gxrom = diagramOf("gxrom");
    const traces = layoutBoard(gxrom).traces;
    expect(traces.filter((trace) => trace.kind === "tap")).toHaveLength(gxrom.taps.length);
    expect(traces.filter((trace) => trace.kind === "bank").map((trace) => trace.tone)).toEqual([
      "cpu",
      "ppu",
    ]);
    const nrom = layoutBoard(diagramOf("nrom")).traces;
    expect(nrom.some((trace) => trace.kind !== "bus")).toBe(false);
  });

  it("draws custom chips square and logic chips long", () => {
    const mmc3 = layoutBoard(diagramOf("mmc3-txrom")).chips.find(
      (chip) => chip.chip.kind === "mapper",
    );
    expect(mmc3?.package).toBe("square");
    expect(mmc3?.width).toBe(mmc3?.height);
    const latch = layoutBoard(diagramOf("gxrom")).chips.find((chip) => chip.chip.kind === "logic");
    expect(latch?.package).toBe("dip");
  });
});

describe("mapSegments", () => {
  it("lays windows along the bar and says which bank a switched one shows now", () => {
    const segments = mapSegments(diagramOf("uxrom").cpu, 0x6000, 0x10000, {
      banks: { prg: [0x8000, 0xa000, 0x1c000, 0x1e000], chr: [] },
      side: "cpu",
    });
    const switched = segments.find((segment) => segment.window.kind === "switchable-rom");
    expect(switched?.range).toBe("$8000–$BFFF");
    expect(switched?.now).toBe("bank 2");
    expect(segments.reduce((sum, segment) => sum + segment.share, 0)).toBeCloseTo(1);
    const fixed = segments.find((segment) => segment.window.kind === "fixed-rom");
    expect(fixed?.now).toBeUndefined();
  });
});

describe("partsOfWindow", () => {
  /** The labels of the parts behind the slice of `id`'s `side` map that starts at `start`. */
  function parts(id: string, side: "cpu" | "ppu", start: number): string[] {
    const diagram = diagramOf(id);
    const window = diagram[side].find((slice) => slice.start === start);
    if (window === undefined) {
      throw new Error(`no slice at ${String(start)}`);
    }
    return partsOfWindow(diagram, side, window).map((chip) => chip.label);
  }

  it("puts the ROM behind a fixed slice, and the latch's chips too behind a switched one", () => {
    expect(parts("uxrom", "cpu", 0xc000)).toEqual(["PRG ROM"]);
    expect(parts("uxrom", "cpu", 0x8000)).toEqual(["PRG ROM", "74HC161", "74HC32"]);
    expect(parts("uxrom", "ppu", 0x0000)).toEqual(["CHR RAM"]);
    expect(parts("uxrom", "cpu", 0x6000), "open bus").toEqual([]);
  });

  it("finds RAM inside the banking chip when the board has no RAM chip, and its battery", () => {
    expect(parts("mmc6-hkrom", "cpu", 0x7000)).toEqual(["MMC6B", "CR2032"]);
    expect(parts("mmc6-hkrom", "ppu", 0x0000)).toEqual(["CHR ROM", "MMC6B"]);
  });

  it("finds a part behind every slice that is not open bus, on every board", () => {
    for (const { id, diagram } of BOARD_ENTRIES) {
      for (const side of ["cpu", "ppu"] as const) {
        for (const window of diagram[side]) {
          if (window.kind !== "open") {
            expect(
              partsOfWindow(diagram, side, window).length,
              `${id} ${side} ${String(window.start)}`,
            ).toBeGreaterThan(0);
          }
        }
      }
    }
  });
});

describe("switchedRanges", () => {
  it("says which ranges a board switches, on each side", () => {
    expect(switchedRanges(diagramOf("uxrom"))).toBe(
      "On this board it switches $8000–$BFFF of the CPU's addresses.",
    );
    expect(switchedRanges(diagramOf("mmc1-sxrom"))).toMatch(
      /^On this board it switches .* of the CPU's addresses, and .* of the PPU's addresses\.$/,
    );
    expect(switchedRanges(diagramOf("nrom")), "NROM switches nothing").toBeUndefined();
  });
});
