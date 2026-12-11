import { describe, expect, it } from "vitest";
import type { Cartridge } from "../../emulator";
import { frameOf } from "../../test/chips";
import { AccessKind } from "../../trace/events";
import { mapperGroup, mapperWrites, mmc3Target, screenSlots } from "./cartridge";

const MMC3: Cartridge = {
  mapper: 4,
  board: "TxROM",
  bankingChip: "MMC3",
  prgRomLength: 128 * 1024,
  chrLength: 128 * 1024,
  chrRamLength: 0,
  chrIsRam: false,
  prgRamLength: 8 * 1024,
  battery: false,
};

describe("the cartridge", () => {
  it("says what each MMC3 register maps in each mode", () => {
    expect(mmc3Target(0, 0x00)).toBe("2 KiB of tiles at $0000");
    expect(mmc3Target(0, 0x80)).toBe("2 KiB of tiles at $1000");
    expect(mmc3Target(5, 0x00)).toBe("1 KiB of tiles at $1C00");
    expect(mmc3Target(5, 0x80)).toBe("1 KiB of tiles at $0C00");
    expect(mmc3Target(6, 0x00)).toBe("8 KiB of program at $8000");
    expect(mmc3Target(6, 0x40)).toBe("8 KiB of program at $C000");
    expect(mmc3Target(7, 0x40)).toBe("8 KiB of program at $A000");
  });

  it("explains the frame's writes to the mapper, following the bank select", () => {
    const snapshot = frameOf([
      { addr: 0x8001, data: 9, kind: AccessKind.Write },
      { addr: 0x8000, data: 0x46, kind: AccessKind.Write },
      { addr: 0x8001, data: 3, kind: AccessKind.Write },
      { addr: 0xe001, data: 0, kind: AccessKind.Write },
      { addr: 0x8000, data: 0, kind: AccessKind.Read },
    ]);
    expect(mapperWrites(MMC3, snapshot).map((write) => write.meaning)).toEqual([
      "bank data, for the register selected before this frame",
      "the next write sets R6",
      "R6 ← 3: 8 KiB of program at $C000",
      "IRQ on",
    ]);
  });

  it("shows how far the MMC1's shift register has filled", () => {
    const group = mapperGroup(
      { ...MMC3, mapper: 1, board: "SxROM", bankingChip: "MMC1" },
      {
        pages: ["ciram-a", "ciram-b", "ciram-a", "ciram-b"],
        mirroring: "vertical",
        irq: false,
        registers: [
          { name: "Shift register", value: 0b1_0100 },
          { name: "Shift writes", value: 3 },
          { name: "Control", value: 0b0_1110 },
        ],
      },
    );
    expect(group.rows[0]?.value).toBe("%101");
    expect(group.rows[1]?.fields.map((field) => field.meaning)).toEqual([
      "one 8 KiB bank",
      "switched at $8000, last bank fixed at $C000",
      "vertical",
    ]);
  });

  it("knows which screen each nametable shows", () => {
    expect(screenSlots(["ciram-a", "ciram-a", "ciram-b", "ciram-b"])).toEqual(["A", "A", "B", "B"]);
    expect(screenSlots(["ciram-a", "ciram-b", "cart-a", "cart-b"])).toEqual(["A", "B", "C", "D"]);
  });

  it("decodes the registers of boards that answer below $8000", () => {
    const nina = { ...MMC3, mapper: 34, board: "NINA-001", bankingChip: "74HCT173" };
    const snapshot = frameOf([
      { addr: 0x7ffc, data: 1, kind: AccessKind.Write },
      { addr: 0x7ffd, data: 1, kind: AccessKind.Write },
      { addr: 0x7fff, data: 5, kind: AccessKind.Write },
      { addr: 0x8000, data: 1, kind: AccessKind.Write },
    ]);
    expect(mapperWrites(nina, snapshot).map((write) => write.meaning)).toEqual([
      "32 KiB program bank 1",
      "4 KiB tile bank 5 at $1000",
      "ignored: the latches are at $7FFD–$7FFF",
    ]);
    const group = mapperGroup(nina, {
      pages: ["ciram-a", "ciram-a", "ciram-b", "ciram-b"],
      mirroring: "horizontal",
      irq: false,
      registers: [{ name: "PRG bank", value: 1 }],
    });
    expect(group.rows.map((register) => register.address)).toEqual([
      "$7FFD",
      "$7FFE",
      "$7FFF",
      undefined,
    ]);
  });

  it("follows the GxROM latch's two fields", () => {
    const gxrom = { ...MMC3, mapper: 66, board: "GxROM", bankingChip: "74HC161" };
    const snapshot = frameOf([{ addr: 0xffff, data: 0x21, kind: AccessKind.Write }]);
    expect(mapperWrites(gxrom, snapshot)[0]?.meaning).toBe(
      "32 KiB program bank 2, 8 KiB tile bank 1",
    );
  });
});
