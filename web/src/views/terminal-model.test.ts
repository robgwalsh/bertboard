import { describe, expect, it } from "vitest";
import { Category } from "../trace/categories";
import { AccessKind, NOT_ROM, type EventColumns } from "../trace/events";
import { causeOf, eventAtFraction, firstFetchAt, hex, scrubCategories } from "./terminal-model";

function events(list: readonly [number, AccessKind][]): EventColumns {
  const count = list.length;
  return {
    count,
    cycles: new BigUint64Array(count),
    scanlines: new Uint16Array(count),
    dots: new Uint16Array(count),
    rendering: new Uint8Array(count),
    addrs: Uint16Array.from(list.map(([addr]) => addr)),
    data: new Uint8Array(count),
    kinds: Uint8Array.from(list.map(([, kind]) => kind)),
    // Program ROM is one bank at $8000.
    romOffsets: Uint32Array.from(list.map(([addr]) => (addr >= 0x8000 ? addr - 0x8000 : NOT_ROM))),
  };
}

describe("firstFetchAt", () => {
  it("finds where the frame first ran a line", () => {
    const frame = events([
      [0x8001, AccessKind.Read],
      [0x8000, AccessKind.OpcodeFetch],
      [0x8001, AccessKind.OpcodeFetch],
    ]);
    expect(firstFetchAt(frame, { romOffsets: [1, 2], addresses: [] })).toBe(2);
    expect(firstFetchAt(frame, { romOffsets: [0x1000], addresses: [] })).toBeUndefined();
  });

  it("tells code in RAM from code in ROM at the same address", () => {
    const frame = events([
      [0x8000, AccessKind.OpcodeFetch],
      [0x0300, AccessKind.OpcodeFetch],
    ]);
    expect(firstFetchAt(frame, { romOffsets: [], addresses: [0x0300] })).toBe(1);
    expect(firstFetchAt(frame, { romOffsets: [], addresses: [0x8000] })).toBeUndefined();
  });
});

describe("causeOf", () => {
  it("credits sprite DMA to the write that started it", () => {
    const frame = events([
      [0x8000, AccessKind.OpcodeFetch],
      [0x4014, AccessKind.Write],
      [0x8003, AccessKind.OamHalted],
      [0x0200, AccessKind.OamRead],
      [0x2004, AccessKind.OamWrite],
      [0x8003, AccessKind.OpcodeFetch],
    ]);
    expect([2, 3, 4].map((i) => causeOf(frame, i))).toEqual([1, 1, 1]);
    expect(causeOf(frame, 5)).toBe(5);
    expect(causeOf(frame, 0)).toBe(0);
  });

  it("leaves DMA alone when its start is in the previous frame", () => {
    expect(causeOf(events([[0x0200, AccessKind.OamRead]]), 0)).toBe(0);
  });

  it("leaves sample DMA with the instruction it interrupted", () => {
    const frame = events([
      [0x4014, AccessKind.Write],
      [0x8003, AccessKind.OpcodeFetch],
      [0x8004, AccessKind.DmcHalted],
      [0xc000, AccessKind.DmcRead],
    ]);
    expect([2, 3].map((i) => causeOf(frame, i))).toEqual([2, 3]);
  });
});

describe("scrubCategories", () => {
  it("keeps the most notable category of each slice", () => {
    const categories = Uint8Array.from([
      Category.Cpu,
      Category.Nmi,
      Category.Cpu,
      Category.Cpu,
      Category.Apu,
      Category.SpriteDma,
    ]);
    expect(Array.from(scrubCategories(categories, 3))).toEqual([
      Category.Nmi,
      Category.Cpu,
      Category.SpriteDma,
    ]);
  });

  it("stretches a short frame across the bar", () => {
    expect(Array.from(scrubCategories(Uint8Array.from([Category.Ppu]), 2))).toEqual([
      Category.Ppu,
      Category.Cpu,
    ]);
    expect(Array.from(scrubCategories(new Uint8Array(0), 2))).toEqual([Category.Cpu, Category.Cpu]);
  });
});

describe("eventAtFraction", () => {
  it("maps a point on the bar to an event, clamped to the frame", () => {
    expect(eventAtFraction(0.5, 100)).toBe(50);
    expect(eventAtFraction(-1, 100)).toBe(0);
    expect(eventAtFraction(1, 100)).toBe(99);
    expect(eventAtFraction(0.5, 0)).toBe(0);
  });
});

describe("hex", () => {
  it("pads upper-case hex", () => {
    expect(hex(0x2a, 2)).toBe("2A");
    expect(hex(0x200, 4)).toBe("0200");
  });
});
