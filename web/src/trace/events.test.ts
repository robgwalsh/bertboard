import { describe, expect, it } from "vitest";
import {
  AccessKind,
  NOT_ROM,
  eventAtCycle,
  flagString,
  placeAt,
  registersAt,
  stepAt,
  type EventColumns,
  type StepColumns,
} from "./events";

function steps(cycles: readonly number[]): StepColumns {
  const count = cycles.length;
  return {
    count,
    cycles: BigUint64Array.from(cycles.map(BigInt)),
    pcs: Uint16Array.from(cycles.map((_, i) => 0x8000 + i)),
    a: Uint8Array.from(cycles.map((_, i) => i)),
    x: new Uint8Array(count),
    y: new Uint8Array(count),
    s: new Uint8Array(count).fill(0xfd),
    p: new Uint8Array(count).fill(0x24),
  };
}

/** Reads of `$8000`, `$0300` and `$8001`, from cycle 7. */
function frame(): EventColumns {
  return {
    count: 3,
    cycles: BigUint64Array.from([7n, 8n, 9n]),
    scanlines: new Uint16Array(3),
    dots: new Uint16Array(3),
    rendering: new Uint8Array(3),
    addrs: Uint16Array.from([0x8000, 0x0300, 0x8001]),
    data: new Uint8Array(3),
    kinds: new Uint8Array(3).fill(AccessKind.Read),
    romOffsets: Uint32Array.from([0x4000, NOT_ROM, 0x4001]),
  };
}

describe("placeAt", () => {
  it("places ROM reads by ROM offset and the rest by address", () => {
    expect(placeAt(frame(), 0)).toEqual({ addr: 0x8000, romOffset: 0x4000 });
    expect(placeAt(frame(), 1)).toEqual({ addr: 0x0300, romOffset: undefined });
  });
});

describe("eventAtCycle", () => {
  it("finds the event recorded on a cycle", () => {
    expect(eventAtCycle(frame(), 8n)).toBe(1);
    expect(eventAtCycle(frame(), 6n)).toBeUndefined();
    expect(eventAtCycle(frame(), 10n)).toBeUndefined();
  });
});

describe("stepAt", () => {
  it("finds the instruction running on a cycle", () => {
    const log = steps([10, 12, 15]);
    expect(stepAt(log, 9n)).toBeUndefined();
    expect(stepAt(log, 10n)).toBe(0);
    expect(stepAt(log, 14n)).toBe(1);
    expect(stepAt(log, 99n)).toBe(2);
  });
});

describe("registersAt", () => {
  it("reads one instruction's registers", () => {
    expect(registersAt(steps([10, 12]), 1)).toEqual({
      pc: 0x8001,
      a: 1,
      x: 0,
      y: 0,
      s: 0xfd,
      p: 0x24,
    });
    expect(registersAt(steps([10]), 1)).toBeUndefined();
  });
});

describe("flagString", () => {
  it("shows set flags in upper case", () => {
    expect(flagString(0x24)).toBe("nv-bdIzc");
    expect(flagString(0xff)).toBe("NV-BDIZC");
  });
});
