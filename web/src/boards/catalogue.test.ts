import { beforeAll, describe, expect, it } from "vitest";
import type { EmulatorModule } from "../emulator";
import { loadTestModule } from "../test/wasm";
import {
  BOARD_ENTRIES,
  FAMILIES,
  entryById,
  entryForBoard,
  entryForMapper,
  filterBoards,
  isEmulated,
} from "./catalogue";
import { NESDEV } from "./sources";
import type { MapWindow } from "./types";

/** Whether `windows` cover `start` up to `end`, in order, with no gaps or overlaps. */
function tiles(windows: readonly MapWindow[], start: number, end: number): boolean {
  let next = start;
  for (const window of windows) {
    if (window.start !== next || window.size <= 0) {
      return false;
    }
    next += window.size;
  }
  return next === end;
}

describe("the board catalogue", () => {
  let module: EmulatorModule;

  beforeAll(async () => {
    module = await loadTestModule();
  });

  it("names each entry once, and gives each a heading, its sources and its wiki page", () => {
    const ids = BOARD_ENTRIES.map((entry) => entry.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const entry of BOARD_ENTRIES) {
      expect(FAMILIES.map((heading) => heading.family)).toContain(entry.family);
      expect(entry.references.length, entry.id).toBeGreaterThan(0);
      expect(entry.wiki.startsWith(NESDEV), entry.id).toBe(true);
    }
  });

  it("draws memory maps that cover the cartridge's address ranges exactly", () => {
    for (const { id, diagram } of BOARD_ENTRIES) {
      expect(tiles(diagram.cpu, 0x6000, 0x10000), `${id}: CPU map`).toBe(true);
      expect(tiles(diagram.ppu, 0x0000, 0x2000), `${id}: PPU map`).toBe(true);
    }
  });

  it("tells the story of every board the core runs", () => {
    for (const board of module.boards) {
      const entry = entryForBoard(board.board);
      expect(entry, board.board).toBeDefined();
      expect(entry?.mappers, board.board).toContain(board.mapper);
    }
  });

  it("knows which entries the core runs from the core itself", () => {
    const emulated = BOARD_ENTRIES.filter((entry) => isEmulated(entry, module.boards));
    expect(emulated.map((entry) => entry.id)).toContain("gxrom");
    expect(emulated.map((entry) => entry.id)).not.toContain("mmc5-exrom");
    const mapper78 = entryById("mapper-78");
    expect(mapper78 && isEmulated(mapper78, module.boards)).toBe(true);
    expect(mapper78 && isEmulated(mapper78, [])).toBe(false);
  });

  it("finds the entry for a mapper number the core cannot run", () => {
    expect(entryForMapper(5)?.id).toBe("mmc5-exrom");
    expect(entryForMapper(4)?.id).toBe("mmc3-txrom");
    expect(entryForMapper(9999)).toBeUndefined();
  });

  it("searches names, other names, makers and mapper numbers", () => {
    const ids = (query: string) => filterBoards(BOARD_ENTRIES, query).map((entry) => entry.id);
    expect(ids("mhrom")).toEqual(["gxrom"]);
    expect(ids("Mapper 66")).toEqual(["gxrom"]);
    expect(ids("konami").length).toBeGreaterThan(2);
    expect(ids("  ")).toHaveLength(BOARD_ENTRIES.length);
  });
});
