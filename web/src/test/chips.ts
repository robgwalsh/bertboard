/** Hand-made chip states and frames, for testing views without the emulator. */

import type { ChipState, EnvelopeState, LengthState, PulseState } from "../chip-state";
import type { FrameSnapshot } from "../emulator";
import type { EventColumns } from "../trace/events";
import { NOT_ROM } from "../trace/events";

const LENGTH: LengthState = { enabled: false, halted: false, count: 0 };
const ENVELOPE: EnvelopeState = { constant: false, looping: false, parameter: 0, decay: 0 };
const PULSE: PulseState = {
  duty: 0,
  timerPeriod: 0,
  envelope: ENVELOPE,
  length: LENGTH,
  sweep: { enabled: false, period: 0, negate: false, shift: 0 },
  output: 0,
};

/** A console just switched on: everything zero, as the chips come up. */
export function idleChips(): ChipState {
  return {
    cpu: {
      a: 0,
      x: 0,
      y: 0,
      s: 0xfd,
      p: 0x24,
      pc: 0x8000,
      nmiPending: false,
      interruptDue: false,
      spriteDmaPage: undefined,
    },
    ppu: {
      control: 0,
      mask: 0,
      status: 0,
      oamAddress: 0,
      v: 0,
      t: 0,
      fineX: 0,
      secondWrite: false,
      readBuffer: 0,
      scanline: 241,
      dot: 1,
      oddFrame: false,
      oam: new Uint8Array(256),
      palette: new Uint8Array(32),
      lineSprites: new Uint8Array(0),
    },
    apu: {
      pulse: [PULSE, PULSE],
      triangle: {
        timerPeriod: 0,
        length: LENGTH,
        control: false,
        linearReload: 0,
        linearCounter: 0,
        output: 0,
      },
      noise: {
        timerPeriod: 3,
        short: false,
        shift: 1,
        envelope: ENVELOPE,
        length: LENGTH,
        output: 0,
      },
      dmc: {
        irqEnabled: false,
        looping: false,
        timerPeriod: 213,
        level: 0,
        sampleAddress: 0xc000,
        sampleLength: 1,
        address: 0xc000,
        remaining: 0,
        bufferFull: false,
        irq: false,
      },
      frameCounter: { fiveStep: false, irqInhibit: false, irq: false, cycle: 0 },
    },
    mapper: {
      pages: ["ciram-a", "ciram-a", "ciram-b", "ciram-b"],
      mirroring: "horizontal",
      irq: false,
      registers: [],
    },
    pads: [
      { shift: 0, strobe: false },
      { shift: 0, strobe: false },
    ],
    ram: new Uint8Array(0x800),
    nametables: new Uint8Array(0x1000),
    patterns: new Uint8Array(0x2000),
    picturePatterns: new Uint8Array(0x2000),
    spritePatterns: new Uint8Array(64 * 32),
    vectors: { nmi: 0x8000, reset: 0x8000, irq: 0x8000 },
  };
}

/** A bus cycle for {@link frameOf}. */
/**
 * Chips at power-on but with every sound channel busy, its length counter
 * full and the DMC mid-sample: the views' lines as long as they get.
 */
export function busyChips(): ChipState {
  const chips = idleChips();
  const full = <T extends { readonly length: ChipState["apu"]["noise"]["length"] }>(
    channel: T,
  ) => ({
    ...channel,
    length: { ...channel.length, enabled: true, count: 254 },
  });
  return {
    ...chips,
    apu: {
      ...chips.apu,
      dmc: { ...chips.apu.dmc, remaining: 4081, level: 127, address: 0xffff },
      pulse: chips.apu.pulse.map(full),
      triangle: full(chips.apu.triangle),
      noise: full(chips.apu.noise),
    },
  };
}

export interface TestEvent {
  readonly addr: number;
  readonly data?: number;
  readonly kind: number;
  readonly scanline?: number;
  readonly dot?: number;
  readonly rendering?: boolean;
}

/** Event columns holding `events`, on consecutive cycles from 100. */
export function eventsOf(events: readonly TestEvent[]): EventColumns {
  return {
    count: events.length,
    cycles: BigUint64Array.from(events, (_, index) => BigInt(100 + index)),
    scanlines: Uint16Array.from(events, (event) => event.scanline ?? 241),
    dots: Uint16Array.from(events, (event) => event.dot ?? 1),
    rendering: Uint8Array.from(events, (event) => (event.rendering === true ? 1 : 0)),
    addrs: Uint16Array.from(events, (event) => event.addr),
    data: Uint8Array.from(events, (event) => event.data ?? 0),
    kinds: Uint8Array.from(events, (event) => event.kind),
    romOffsets: Uint32Array.from(events, () => NOT_ROM),
  };
}

/** A frame of `events` with no instructions logged, and `chips` as its end. */
export function frameOf(events: readonly TestEvent[], chips = idleChips()): FrameSnapshot {
  return {
    frame: 1,
    picture: new Uint8ClampedArray(256 * 240 * 4),
    events: eventsOf(events),
    steps: {
      count: 0,
      cycles: new BigUint64Array(0),
      pcs: new Uint16Array(0),
      a: new Uint8Array(0),
      x: new Uint8Array(0),
      y: new Uint8Array(0),
      s: new Uint8Array(0),
      p: new Uint8Array(0),
    },
    video: { patternReads: 0, nametableReads: 0, attributeReads: 0, writes: 0 },
    banks: {
      prg: [0, 0x2000, 0, 0x2000],
      chr: [0, 0x400, 0x800, 0xc00, 0x1000, 0x1400, 0x1800, 0x1c00],
    },
    buttons: [0, 0],
    chips,
  };
}
