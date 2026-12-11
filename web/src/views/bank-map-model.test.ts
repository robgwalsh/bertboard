import { describe, expect, it } from "vitest";
import type { Cartridge } from "../emulator";
import { AccessKind, NOT_ROM, type EventColumns } from "../trace/events";
import { bankMap, heat } from "./bank-map-model";

/** 64 KiB of program ROM and 8 KiB of character ROM, as on a small MMC3 board. */
const CARTRIDGE: Cartridge = {
  mapper: 4,
  board: "TxROM",
  bankingChip: "MMC3",
  prgRomLength: 0x10000,
  chrLength: 0x2000,
  chrRamLength: 0,
  chrIsRam: false,
  prgRamLength: 0x2000,
  battery: false,
};

function reads(romOffsets: readonly number[]): EventColumns {
  const count = romOffsets.length;
  return {
    count,
    cycles: new BigUint64Array(count),
    scanlines: new Uint16Array(count),
    dots: new Uint16Array(count),
    rendering: new Uint8Array(count),
    addrs: new Uint16Array(count),
    data: new Uint8Array(count),
    kinds: new Uint8Array(count).fill(AccessKind.Read),
    romOffsets: Uint32Array.from(romOffsets),
  };
}

describe("bankMap", () => {
  it("shows which window each bank fills and how often the frame read it", () => {
    const map = bankMap(
      CARTRIDGE,
      {
        // Bank 1 at $8000 and $A000 alike, the last two fixed at $C000.
        prg: [0x2000, 0x2000, 0xc000, 0xe000],
        chr: [0x0000, 0x0400, 0x0800, 0x0c00, 0x1000, 0x1400, 0x1800, 0x1c00],
      },
      reads([0x2000, 0x2001, 0xe000, NOT_ROM]),
    );
    expect(map.prg).toHaveLength(8);
    expect(map.prg[1]).toEqual({ index: 1, windows: [0x8000, 0xa000], reads: 2 });
    expect(map.prg[6]).toEqual({ index: 6, windows: [0xc000], reads: 0 });
    expect(map.prg[7]).toEqual({ index: 7, windows: [0xe000], reads: 1 });
    expect(map.prg[0]?.windows).toEqual([]);
    expect(map.busiestPrg).toBe(2);
    expect(map.chr).toHaveLength(8);
    expect(map.chr[5]).toEqual({ index: 5, windows: [0x1400] });
  });
});

describe("heat", () => {
  it("shows any reading at all, brightest for the busiest bank", () => {
    expect(heat(0, 10)).toBe(0);
    expect(heat(1, 10)).toBeGreaterThan(0.2);
    expect(heat(10, 10)).toBe(1);
    expect(heat(0, 0)).toBe(0);
  });
});
