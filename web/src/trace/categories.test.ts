import { describe, expect, it } from "vitest";
import { Category, categorize, summarize } from "./categories";
import { AccessKind, NOT_ROM, type EventColumns } from "./events";

interface Event {
  scanline: number;
  dot?: number;
  addr: number;
  kind: AccessKind;
  rendering?: boolean;
}

function columns(events: readonly Event[]): EventColumns {
  return {
    count: events.length,
    cycles: BigUint64Array.from(events.map((_, i) => BigInt(i))),
    scanlines: Uint16Array.from(events.map((e) => e.scanline)),
    dots: Uint16Array.from(events.map((e) => e.dot ?? 0)),
    rendering: Uint8Array.from(events.map((e) => (e.rendering === true ? 1 : 0))),
    addrs: Uint16Array.from(events.map((e) => e.addr)),
    data: new Uint8Array(events.length),
    kinds: Uint8Array.from(events.map((e) => e.kind)),
    romOffsets: new Uint32Array(events.length).fill(NOT_ROM),
  };
}

describe("categorize", () => {
  it("names the video, sprite DMA and NMI traffic", () => {
    expect(categorize(0xfffa, AccessKind.Read)).toBe(Category.Nmi);
    expect(categorize(0x4014, AccessKind.Write)).toBe(Category.SpriteDma);
    expect(categorize(0x0200, AccessKind.OamRead)).toBe(Category.SpriteDma);
    expect(categorize(0x2004, AccessKind.OamWrite)).toBe(Category.SpriteDma);
    expect(categorize(0x8000, AccessKind.OamHalted)).toBe(Category.SpriteDma);
    expect(categorize(0xc000, AccessKind.DmcRead)).toBe(Category.SampleDma);
    expect(categorize(0x4016, AccessKind.DmcHalted), "even on a port").toBe(Category.SampleDma);
    expect(categorize(0x2007, AccessKind.Write)).toBe(Category.PpuData);
    expect(categorize(0x3fff, AccessKind.Read), "a mirror of $2007").toBe(Category.PpuData);
    expect(categorize(0x2002, AccessKind.Read)).toBe(Category.Ppu);
  });

  it("tells controllers from sound", () => {
    expect(categorize(0x4016, AccessKind.Write)).toBe(Category.Controller);
    expect(categorize(0x4017, AccessKind.Read)).toBe(Category.Controller);
    expect(categorize(0x4017, AccessKind.Write), "the frame counter").toBe(Category.Apu);
    expect(categorize(0x4000, AccessKind.Write)).toBe(Category.Apu);
    expect(categorize(0x4015, AccessKind.Read), "APU status").toBe(Category.Apu);
  });

  it("leaves ordinary code and memory to the CPU", () => {
    expect(categorize(0xfffa, AccessKind.OpcodeFetch)).toBe(Category.Cpu);
    expect(categorize(0x8000, AccessKind.OpcodeFetch)).toBe(Category.Cpu);
    expect(categorize(0x0300, AccessKind.Write)).toBe(Category.Cpu);
    expect(categorize(0x6000, AccessKind.Write)).toBe(Category.Cpu);
    expect(categorize(0xe000, AccessKind.Write)).toBe(Category.Mapper);
    expect(categorize(0xe000, AccessKind.Read)).toBe(Category.Cpu);
  });
});

describe("summarize", () => {
  it("classifies each event", () => {
    const summary = summarize(
      columns([
        { scanline: 241, addr: 0xfffa, kind: AccessKind.Read },
        { scanline: 241, addr: 0x2007, kind: AccessKind.Write },
        { scanline: 241, addr: 0x2007, kind: AccessKind.Write },
      ]),
    );
    expect(Array.from(summary.categories)).toEqual([
      Category.Nmi,
      Category.PpuData,
      Category.PpuData,
    ]);
  });

  it("flags video memory traffic while the PPU draws", () => {
    const summary = summarize(
      columns([
        { scanline: 245, addr: 0x2007, kind: AccessKind.Write, rendering: true },
        { scanline: 100, addr: 0x2007, kind: AccessKind.Write, rendering: true },
        { scanline: 100, addr: 0x2007, kind: AccessKind.Write, rendering: false },
        { scanline: 100, addr: 0x2005, kind: AccessKind.Write, rendering: true },
        { scanline: 261, addr: 0x2006, kind: AccessKind.Write, rendering: true },
        { scanline: 240, addr: 0x2007, kind: AccessKind.Read, rendering: true },
      ]),
    );
    expect(summary.spills).toEqual([1, 4]);
  });
});
