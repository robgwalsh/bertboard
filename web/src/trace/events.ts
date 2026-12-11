/** What kind of bus cycle an event records (`nes_trace::AccessKind`). */
export const AccessKind = {
  OpcodeFetch: 0,
  Read: 1,
  Write: 2,
  /** The CPU repeating a read while sprite DMA holds it halted. */
  OamHalted: 3,
  OamRead: 4,
  OamWrite: 5,
  /** The CPU repeating a read while sample DMA holds it halted. */
  DmcHalted: 6,
  /** Sample DMA fetching a byte for the APU's DMC channel. */
  DmcRead: 7,
} as const;

export type AccessKind = (typeof AccessKind)[keyof typeof AccessKind];

/** Short names for each kind, indexed by its value. */
export const ACCESS_KIND_NAMES: readonly string[] = [
  "fetch",
  "read",
  "write",
  "oam halt",
  "oam read",
  "oam write",
  "dmc halt",
  "dmc read",
];

/** The `romOffsets` entry of an event that was not a read of program ROM (`nes_trace::NOT_ROM`). */
export const NOT_ROM = 0xffff_ffff;

/**
 * Where a byte lives. Program ROM is told apart by offset into the ROM,
 * because bank-switched programs run different code at the same address;
 * anything else by CPU address.
 */
export interface Place {
  readonly addr: number;
  /** The offset into program ROM, for a byte of program ROM. */
  readonly romOffset: number | undefined;
}

/** Where the bytes one source line produced live. */
export interface SourcePlaces {
  /** Offsets into program ROM. */
  readonly romOffsets: readonly number[];
  /** CPU addresses outside program ROM, such as variables in RAM. */
  readonly addresses: readonly number[];
}

/** Every bus cycle of one frame, oldest first, one array per field. */
export interface EventColumns {
  readonly count: number;
  readonly cycles: BigUint64Array;
  readonly scanlines: Uint16Array;
  readonly dots: Uint16Array;
  /** 1 where rendering was enabled, 0 where not. */
  readonly rendering: Uint8Array;
  readonly addrs: Uint16Array;
  readonly data: Uint8Array;
  readonly kinds: Uint8Array;
  /** Where each read of program ROM landed in it, or {@link NOT_ROM}. */
  readonly romOffsets: Uint32Array;
}

/** Where the byte event `index` read or wrote lives. */
export function placeAt(events: EventColumns, index: number): Place {
  const offset = events.romOffsets[index] ?? NOT_ROM;
  return { addr: events.addrs[index] ?? 0, romOffset: offset === NOT_ROM ? undefined : offset };
}

/** Index of the event on `cycle`, if the frame recorded that cycle. A frame records every cycle. */
export function eventAtCycle(events: EventColumns, cycle: bigint): number | undefined {
  const first = events.cycles[0];
  if (first === undefined || cycle < first) {
    return undefined;
  }
  const index = Number(cycle - first);
  return events.cycles[index] === cycle ? index : undefined;
}

/** The CPU's registers at the start of each instruction of one frame. */
export interface StepColumns {
  readonly count: number;
  readonly cycles: BigUint64Array;
  readonly pcs: Uint16Array;
  readonly a: Uint8Array;
  readonly x: Uint8Array;
  readonly y: Uint8Array;
  readonly s: Uint8Array;
  readonly p: Uint8Array;
}

/** The CPU's registers at one instruction. */
export interface Registers {
  readonly pc: number;
  readonly a: number;
  readonly x: number;
  readonly y: number;
  readonly s: number;
  readonly p: number;
}

/** Index of the instruction running at `cycle`: the last that started on or before it. */
export function stepAt(steps: StepColumns, cycle: bigint): number | undefined {
  let low = 0;
  let high = steps.count;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if ((steps.cycles[middle] ?? 0n) <= cycle) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return low === 0 ? undefined : low - 1;
}

/** The registers at the start of instruction `index`. */
export function registersAt(steps: StepColumns, index: number): Registers | undefined {
  if (index < 0 || index >= steps.count) {
    return undefined;
  }
  return {
    pc: steps.pcs[index] ?? 0,
    a: steps.a[index] ?? 0,
    x: steps.x[index] ?? 0,
    y: steps.y[index] ?? 0,
    s: steps.s[index] ?? 0,
    p: steps.p[index] ?? 0,
  };
}

/** The status flags from bit 7 down to bit 0. Bit 5 has no flag. */
const FLAG_LETTERS = ["N", "V", "-", "B", "D", "I", "Z", "C"] as const;

/** The status flags as letters, upper case when set: `NV-BDIZC`. */
export function flagString(p: number): string {
  return FLAG_LETTERS.map((letter, bit) =>
    (p & (0x80 >> bit)) !== 0 ? letter : letter.toLowerCase(),
  ).join("");
}
