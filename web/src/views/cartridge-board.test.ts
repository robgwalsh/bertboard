import { describe, expect, it } from "vitest";
import { BOARD_ENTRIES } from "../boards/catalogue";
import type { Cartridge } from "../emulator";
import type { Box } from "./dies/die";
import { cartridgeLayout, cartridgeParts } from "./cartridge-board";
import { CARTRIDGE, SLOT_THROAT } from "./motherboard";

const KIB = 1024;

function cartridge(overrides: Partial<Cartridge>): Cartridge {
  return {
    mapper: 0,
    board: "NROM",
    bankingChip: undefined,
    prgRomLength: 32 * KIB,
    chrLength: 8 * KIB,
    chrRamLength: 0,
    chrIsRam: false,
    prgRamLength: 0,
    battery: false,
    ...overrides,
  };
}

const MMC3 = cartridge({
  mapper: 4,
  board: "TxROM",
  bankingChip: "MMC3",
  prgRomLength: 256 * KIB,
  chrLength: 128 * KIB,
  prgRamLength: 8 * KIB,
  battery: true,
});

const inside = (box: Box, outer: Box) =>
  box.x >= outer.x &&
  box.y >= outer.y &&
  box.x + box.width <= outer.x + outer.width &&
  box.y + box.height <= outer.y + outer.height;

const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

describe("cartridgeParts", () => {
  it("takes the memory from the cartridge and the wiring from its board", () => {
    expect(cartridgeParts(MMC3, undefined).map((chip) => `${chip.label} ${chip.size}`)).toEqual([
      "PRG ROM 256 KiB",
      "CHR ROM 128 KiB",
      "PRG RAM 8 KiB",
      "Battery ",
      "MMC3 ",
    ]);
  });

  it("gives a board with no banking chip none", () => {
    const layout = cartridgeLayout(cartridge({}));
    expect(layout.opens.mapper).toEqual([]);
    expect(layout.opens.prg.map((placed) => placed.chip.size)).toEqual(["32 KiB"]);
  });

  it("makes the banking chips of a board built from logic chips its mapper, together", () => {
    const uxrom = cartridge({ mapper: 2, board: "UxROM", bankingChip: "74HC161" });
    expect(cartridgeLayout(uxrom).opens.mapper.map((placed) => placed.chip.label)).toEqual([
      "74HC161",
      "74HC32",
    ]);
  });

  it("draws both kinds of character memory on a board with both", () => {
    const tqrom = cartridge({ chrLength: 72 * KIB, chrRamLength: 8 * KIB });
    expect(cartridgeLayout(tqrom).opens.chr.map((placed) => placed.chip.kind)).toEqual([
      "chr-rom",
      "chr-ram",
    ]);
  });
});

describe("cartridgeLayout", () => {
  it("fits every board's parts on the cartridge, clear of the connector's throat and apart", () => {
    const full = cartridge({
      chrLength: 136 * KIB,
      chrRamLength: 8 * KIB,
      prgRamLength: 8 * KIB,
      battery: true,
    });
    for (const entry of BOARD_ENTRIES) {
      const layout = cartridgeLayout(full, entry);
      const parts = [
        ...layout.opens.prg,
        ...layout.opens.chr,
        ...layout.opens.mapper,
        ...layout.others,
      ];
      for (const part of parts) {
        expect(inside(part, CARTRIDGE), `${entry.id}: ${part.chip.label}`).toBe(true);
        expect(part.y, `${entry.id}: ${part.chip.label}`).toBeGreaterThan(
          SLOT_THROAT.y + SLOT_THROAT.height,
        );
      }
      const clashes = parts.flatMap((a, index) =>
        parts
          .slice(index + 1)
          .filter((b) => overlaps(a, b))
          .map((b) => `${a.chip.label} / ${b.chip.label}`),
      );
      expect(clashes, entry.id).toEqual([]);
    }
  });
});
