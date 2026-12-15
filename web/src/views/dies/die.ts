/**
 * The shared shape of the Hardware panel's chip views: a die of functional
 * blocks, each lit when the selected cycle used it and glowing with the
 * frame's use of it, and tables of registers that say what each bit means.
 *
 * The blocks name the units the hardware documentation describes, which
 * is what the emulator models, and each chip's `*-floorplan.ts` places them
 * where its die has them (`floorplan.ts` holds what those share).
 */

import type { Opcode } from "../../chip-state";
import type { BankWindows, FrameSnapshot } from "../../emulator";
import {
  AccessKind,
  eventAtCycle,
  registersAt,
  stepAt,
  type Place,
  type Registers,
} from "../../trace/events";
import type { PartInfo } from "../hardware-parts";
import { causeOf, hex } from "../terminal-model";

/** The colours of an opened die's units, which each chip's plan gives to a kind of work (`Work`). */
export type Dye = "rose" | "gold" | "iris" | "teal" | "leaf";

/** What a part is, which decides its colour, as on the board; or an opened die's unit's own. */
export type Tone = "cpu" | "wram" | "ppu" | "nmi" | "apu" | "pads" | "glue" | Dye;

/** A rectangle in a die's coordinates. */
export interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Where each unit of a die is: the piece its name is in, then any others. */
export type UnitPlaces<Id extends string> = Readonly<Record<Id, readonly [Box, ...Box[]]>>;

/** A unit in its place on a drawing: the piece its name is in, and the rest of it. */
export interface PlacedUnit extends Box {
  readonly more?: readonly Box[];
}

/** The units at `places` in a die's picture, each put on the drawing by `place`. */
export function placeUnits<Id extends string>(
  places: UnitPlaces<Id>,
  place: (box: Box) => Box,
): Readonly<Record<Id, PlacedUnit>> {
  const placed = {} as Record<Id, PlacedUnit>;
  for (const id in places) {
    const [first, ...rest] = places[id];
    placed[id] = { ...place(first), more: rest.map(place) };
  }
  return placed;
}

/** Every piece of `unit`. */
export function piecesOf(unit: PlacedUnit): readonly [Box, ...Box[]] {
  return [unit, ...(unit.more ?? [])];
}

/** One functional block of a chip. */
export interface DieBlock<Id extends string = string> extends PlacedUnit {
  readonly id: Id;
  readonly tone: Tone;
  readonly title: string;
  /** Short lines under the title: values worth seeing at a glance. */
  readonly lines: readonly string[];
  /** Whether the selected cycle used it. */
  readonly lit: boolean;
  /** How much the frame used it, from 0 (not at all) to 1. */
  readonly heat: number;
  /** What it is, for its tooltip. */
  readonly info: PartInfo;
}

/**
 * Where a block's words go, from its top left: the title's and first
 * line's baselines, the gap between lines, and the indent.
 */
export const WORDS = { left: 10, title: 26, line: 48, stride: 20 } as const;

/** A chip drawn as blocks, in a box `width` × `height`. */
export interface Die<Id extends string = string> {
  readonly width: number;
  readonly height: number;
  readonly blocks: readonly DieBlock<Id>[];
}

/** One bit field of a register, and what its value means. */
export interface Field {
  /** Which bits, as `7`, or `4–3`. */
  readonly bits: string;
  readonly name: string;
  /** What the field's value means now, in plain words. */
  readonly meaning: string;
}

/** One register, its value and what it means. */
export interface RegisterRow {
  /** Where the CPU reaches it, such as `$2000`; undefined for internal ones. */
  readonly address: string | undefined;
  readonly name: string;
  /** Its value, as the hardware documentation writes it, or a decoded number. */
  readonly value: string;
  /** A note on the value, such as that it is write-only and this was the last write. */
  readonly note: string | undefined;
  readonly fields: readonly Field[];
}

/** Registers shown together, under a heading. */
export interface RegisterGroup {
  readonly title: string;
  readonly rows: readonly RegisterRow[];
}

/** `$` and `digits` hex digits. */
export function dollar(value: number, digits: number): string {
  return `$${hex(value, digits)}`;
}

/** `value`'s bits from `high` down to `low`. */
export function bits(value: number, high: number, low: number): number {
  return (value >> low) & ((1 << (high - low + 1)) - 1);
}

/** Whether bit `n` of `value` is set. */
export function bit(value: number, n: number): boolean {
  return ((value >> n) & 1) !== 0;
}

/** A byte as eight binary digits, in two groups of four. */
export function binary8(value: number): string {
  const digits = (value & 0xff).toString(2).padStart(8, "0");
  return `%${digits.slice(0, 4)} ${digits.slice(4)}`;
}

/** A register row: `fields` may be empty. */
export function row(
  address: string | undefined,
  name: string,
  value: string,
  fields: readonly Field[] = [],
  note?: string,
): RegisterRow {
  return { address, name, value, note, fields };
}

/** A field. */
export function field(bitRange: string, name: string, meaning: string): Field {
  return { bits: bitRange, name, meaning };
}

/** Yes or no, for a flag. */
export function yesNo(on: boolean): string {
  return on ? "yes" : "no";
}

/**
 * How brightly to draw a block used `count` times in a frame. Use spans
 * four orders of magnitude, from a few register writes to tens of
 * thousands of fetches, so brightness follows its logarithm and any use at
 * all shows.
 */
export function heatOf(count: number): number {
  if (count <= 0) {
    return 0;
  }
  return Math.min(0.25 + (0.75 * Math.log10(1 + count)) / Math.log10(1 + 40_000), 1);
}

/** The instruction that a cycle belongs to. */
export interface InstructionAt {
  /** The registers as it started. */
  readonly before: Registers;
  /** Its opcode, if its first cycle fetched one (interrupt sequences do not). */
  readonly opcode: number | undefined;
  /** How the CPU decodes that opcode. */
  readonly decoded: Opcode | undefined;
}

/** The bus cycle being looked at, and the instruction it belongs to. */
export interface CycleAt {
  readonly index: number;
  readonly kind: number;
  readonly addr: number;
  readonly data: number;
  readonly scanline: number;
  readonly dot: number;
  readonly rendering: boolean;
  readonly instruction: InstructionAt | undefined;
}

/**
 * Event `index` of `snapshot` and the instruction it belongs to. Sprite DMA
 * cycles belong to the `$4014` write that started them.
 */
export function cycleAt(
  snapshot: FrameSnapshot,
  index: number,
  opcodes: readonly Opcode[],
): CycleAt | undefined {
  const { events, steps } = snapshot;
  if (index < 0 || index >= events.count) {
    return undefined;
  }
  const cycle = events.cycles[causeOf(events, index)];
  const step = cycle === undefined ? undefined : stepAt(steps, cycle);
  const before = step === undefined ? undefined : registersAt(steps, step);
  const start = step === undefined ? undefined : steps.cycles[step];
  const first = start === undefined ? undefined : eventAtCycle(events, start);
  const opcode =
    first !== undefined && events.kinds[first] === AccessKind.OpcodeFetch
      ? events.data[first]
      : undefined;
  return {
    index,
    kind: events.kinds[index] ?? AccessKind.Read,
    addr: events.addrs[index] ?? 0,
    data: events.data[index] ?? 0,
    scanline: events.scanlines[index] ?? 0,
    dot: events.dots[index] ?? 0,
    rendering: events.rendering[index] === 1,
    instruction:
      before === undefined
        ? undefined
        : {
            before,
            opcode,
            decoded: opcode === undefined ? undefined : opcodes[opcode],
          },
  };
}

/** Whether event kind `kind` is a write by the CPU. */
export function isCpuWrite(kind: number): boolean {
  return kind === AccessKind.Write;
}

/**
 * Where code at `addr` lives: in program ROM, by the 8 KiB window `addr`
 * falls in, for `$8000`–`$FFFF`; by address elsewhere.
 */
export function codePlace(addr: number, banks: BankWindows): Place {
  const window = addr >= 0x8000 ? banks.prg[(addr - 0x8000) >> 13] : undefined;
  return { addr, romOffset: window === undefined ? undefined : window + (addr & 0x1fff) };
}
