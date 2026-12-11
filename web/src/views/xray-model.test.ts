import { describe, expect, it } from "vitest";
import { AccessKind } from "../trace/events";
import { NO_VIDEO_TRAFFIC, type FrameTraffic } from "../trace/traffic";
import { cycleRoute, wireLevel, wireLoads } from "./xray-model";

/** A frame like Mega Blast's: busy buses, and a thin channel between them. */
const FRAME: FrameTraffic = {
  prgReads: 18_000,
  wramReads: 5_000,
  wramWrites: 2_000,
  ppuReads: 30,
  ppuWrites: 64,
  oamDmaBytes: 256,
  dmcBytes: 0,
  apuAccesses: 38,
  controllerAccesses: 10,
  nmis: 1,
  rendering: true,
  video: { patternReads: 20_000, nametableReads: 8_600, attributeReads: 8_200, writes: 64 },
};

const IDLE: FrameTraffic = {
  ...FRAME,
  prgReads: 0,
  wramReads: 0,
  wramWrites: 0,
  ppuReads: 0,
  ppuWrites: 0,
  oamDmaBytes: 0,
  apuAccesses: 0,
  controllerAccesses: 0,
  nmis: 0,
  rendering: false,
  video: NO_VIDEO_TRAFFIC,
};

describe("wireLoads", () => {
  it("lights busier wires brighter, on a logarithmic scale", () => {
    const loads = wireLoads(FRAME);
    expect(loads.prg.bytes).toBe(18_000);
    expect(loads.latch.bytes).toBe(20_000 + 8_600 + 8_200 + 64);
    expect(loads.dma.bytes).toBe(256);
    expect(loads.pads.level).toBeLessThan(loads.dma.level);
    expect(loads.dma.level).toBeLessThan(loads.prg.level);
    expect(loads.pads.level).toBeGreaterThan(0.25);
    expect(loads.nmi.level).toBe(1);
    expect(loads.video.bytes).toBe(256 * 240);
  });

  it("leaves idle wires dark", () => {
    const loads = wireLoads(IDLE);
    expect(Object.values(loads).every((load) => load.level === 0)).toBe(true);
    expect(wireLevel(1e9)).toBe(1);
  });
});

const NROM = { board: "NROM", bankingChip: undefined };
const MMC3 = { board: "TxROM", bankingChip: "MMC3" };

describe("cycleRoute", () => {
  it("names what answers on the cartridge", () => {
    expect(cycleRoute(0x8000, AccessKind.Write, 0x06, undefined, MMC3)).toEqual({
      wires: ["prg"],
      chips: ["cpu", "mapper"],
      text: "The CPU writes $06 to $8000, a register of the cartridge's MMC3.",
      signals: ["cpu-address", "cpu-data", "cpu-rw", "m2", "romsel"],
    });
    expect(cycleRoute(0x8000, AccessKind.Write, 0x06, undefined, NROM).text).toBe(
      "The CPU writes $06 to $8000 on the cartridge, which NROM ignores.",
    );
    expect(cycleRoute(0x6000, AccessKind.Write, 0x80, undefined, MMC3).text).toBe(
      "The CPU writes $80 to $6000 in the cartridge's RAM.",
    );
    expect(cycleRoute(0x5000, AccessKind.Read, 0x50, undefined, NROM).text).toBe(
      "The CPU reads $5000, where nothing on a NROM board answers.",
    );
  });

  it("finds the registers of boards that answer below $8000", () => {
    const nina03 = { board: "NINA-03/06", bankingChip: "discrete latch" };
    expect(cycleRoute(0x4100, AccessKind.Write, 0x09, undefined, nina03)).toEqual({
      wires: ["prg"],
      chips: ["cpu", "mapper"],
      text: "The CPU writes $09 to $4100, a register of the cartridge's discrete latch.",
      signals: ["cpu-address", "cpu-data", "cpu-rw", "m2"],
    });
    expect(cycleRoute(0x8000, AccessKind.Write, 0x09, undefined, nina03).text).toBe(
      "The CPU writes $09 to $8000 on the cartridge, which NINA-03/06 ignores.",
    );
    const nina001 = { board: "NINA-001", bankingChip: "74HCT173" };
    expect(cycleRoute(0x7ffd, AccessKind.Write, 0x01, undefined, nina001).text).toBe(
      "The CPU writes $01 to $7FFD, a register of the cartridge's 74HCT173, and to the RAM beneath it.",
    );
  });

  it("follows each kind of cycle along the wires it uses", () => {
    expect(cycleRoute(0x8034, AccessKind.OpcodeFetch, 0xa9, "reset+3", NROM)).toEqual({
      wires: ["prg"],
      chips: ["cpu", "prg"],
      text: "The CPU fetches an opcode from $8034 (reset+3) in PRG-ROM.",
      signals: ["cpu-address", "cpu-data", "cpu-rw", "m2", "romsel"],
    });
    expect(cycleRoute(0x2007, AccessKind.Write, 0x21, "PPUDATA", NROM).wires).toEqual([
      "decoder",
      "registers",
    ]);
    expect(cycleRoute(0x0203, AccessKind.OamRead, 0x40, undefined, NROM).text).toBe(
      "Sprite DMA reads $0203 in work RAM.",
    );
    expect(cycleRoute(0x2004, AccessKind.OamWrite, 0x40, "OAMDATA", NROM).wires).toEqual(["dma"]);
    expect(cycleRoute(0xc040, AccessKind.DmcRead, 0xaa, undefined, NROM).wires).toEqual([
      "prg",
      "audio",
    ]);
    expect(cycleRoute(0x4016, AccessKind.Read, 0x41, "JOY1", NROM).wires).toEqual(["pads"]);
    expect(cycleRoute(0x4017, AccessKind.Write, 0x40, undefined, NROM).wires).toEqual([]);
    expect(cycleRoute(0xfffa, AccessKind.Read, 0x00, undefined, NROM).wires).toEqual([
      "prg",
      "nmi",
    ]);
    expect(cycleRoute(0x8003, AccessKind.DmcHalted, 0, undefined, NROM).chips).toEqual(["cpu"]);
  });

  it("says which of the cartridge's pins a cycle used", () => {
    // /ROMSEL goes low only for $8000–$FFFF; RAM at $6000 sees the bus without it.
    expect(cycleRoute(0x6000, AccessKind.Write, 0x80, undefined, MMC3).signals).toEqual([
      "cpu-address",
      "cpu-data",
      "cpu-rw",
      "m2",
    ]);
    expect(cycleRoute(0xc040, AccessKind.DmcRead, 0xaa, undefined, NROM).signals).toContain(
      "romsel",
    );
    expect(cycleRoute(0x0203, AccessKind.Read, 0x40, undefined, NROM).signals).toEqual([]);
    expect(cycleRoute(0x2007, AccessKind.Write, 0x21, "PPUDATA", NROM).signals).toEqual([]);
  });

  it("lights the controller a cycle reached", () => {
    expect(cycleRoute(0x4016, AccessKind.Write, 0x01, "JOY1", NROM)).toEqual({
      wires: ["pads"],
      chips: ["cpu", "pad1", "pad2"],
      text: "The CPU writes $01 to $4016 (JOY1), the strobe of both controllers.",
      signals: [],
    });
    expect(cycleRoute(0x4016, AccessKind.Read, 0x41, "JOY1", NROM).chips).toEqual(["cpu", "pad1"]);
    expect(cycleRoute(0x4017, AccessKind.Read, 0x40, "JOY2", NROM)).toEqual({
      wires: ["pads"],
      chips: ["cpu", "pad2"],
      text: "The CPU reads controller 2 at $4017 (JOY2).",
      signals: [],
    });
  });
});
