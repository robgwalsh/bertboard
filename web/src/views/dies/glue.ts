/**
 * The mainboard's glue logic as the Hardware panel draws it, as the two
 * chips' dies (`glue-floorplan.ts`): the address decoder that picks which
 * part answers the CPU, and the octal latch that holds the low byte of the
 * PPU's address while its data travels.
 *
 * - https://www.nesdev.org/wiki/74139
 * - https://www.nesdev.org/wiki/CPU_memory_map
 * - https://www.nesdev.org/wiki/PPU_pinout
 * - https://www.nesdev.org/wiki/PPU_rendering
 */

import type { Cartridge, FrameSnapshot } from "../../emulator";
import { partInfo } from "../hardware-parts";
import { heatOf, type CycleAt, type Die, type DieBlock } from "./die";
import { GLUE_BOXES, GLUE_DIE_HEIGHT, GLUE_DIE_WIDTH } from "./glue-floorplan";

export type GlueBlock = "decoder" | "latch";

/** One case of the decoder: the top address lines, and who answers. */
export interface DecodeRange {
  /** A15, A14 and A13, as `0`, `1` or `x` for either. */
  readonly lines: string;
  readonly start: number;
  readonly end: number;
  readonly answers: string;
  /** The select signal it makes, if the decoder makes one for this range. */
  readonly signal: string | undefined;
}

/**
 * What the decoder makes of the top three address lines. NESdev says the
 * 74LS139 produces /ROMSEL from M2 and A15, and the chip selects of work RAM
 * and the PPU's registers; the 2A03 decodes its own registers inside.
 */
export const DECODE_RANGES: readonly DecodeRange[] = [
  { lines: "000", start: 0x0000, end: 0x1fff, answers: "work RAM", signal: "RAM /CE" },
  { lines: "001", start: 0x2000, end: 0x3fff, answers: "the PPU's registers", signal: "PPU /CS" },
  {
    lines: "010",
    start: 0x4000,
    end: 0x5fff,
    answers: "the 2A03's own registers to $401F; then the cartridge",
    signal: undefined,
  },
  {
    lines: "011",
    start: 0x6000,
    end: 0x7fff,
    answers: "the cartridge (usually its RAM)",
    signal: undefined,
  },
  {
    lines: "1xx",
    start: 0x8000,
    end: 0xffff,
    answers: "the cartridge's ROM and mapper",
    signal: "/ROMSEL",
  },
];

/** Which row of {@link DECODE_RANGES} `addr` falls in. */
export function decodeRow(addr: number): number {
  return DECODE_RANGES.findIndex((range) => addr >= range.start && addr <= range.end);
}

/** The four fetches the PPU makes every 8 dots. */
export const FETCHES = [
  "Nametable byte",
  "Attribute byte",
  "Pattern, low plane",
  "Pattern, high plane",
] as const;

/** What the PPU's bus, and so the latch, is doing on one dot. */
export interface BusDot {
  /** Which of {@link FETCHES} is under way, if one is. */
  readonly fetch: number | undefined;
  /** Whether this is a fetch's first dot: the address goes out and ALE latches its low byte. */
  readonly latching: boolean;
  readonly text: string;
}

/** What the PPU's bus does on `dot` of `scanline`, rendering or not. */
export function busDot(scanline: number, dot: number, rendering: boolean): BusDot {
  const fetching = rendering && (scanline < 240 || scanline === 261) && dot >= 1 && dot <= 340;
  if (!fetching) {
    return {
      fetch: undefined,
      latching: false,
      text: rendering
        ? "No fetches on this line."
        : "Rendering is off: the bus is quiet except for $2007.",
    };
  }
  if (dot >= 337) {
    return { fetch: 0, latching: dot % 2 === 1, text: "Two extra nametable fetches end the line." };
  }
  const step = (dot - 1) % 8;
  const slot = step >> 1;
  const sprite = dot >= 257 && dot <= 320;
  const fetch = sprite && slot < 2 ? 0 : slot;
  const latching = step % 2 === 0;
  const what = sprite
    ? slot < 2
      ? "a nametable fetch the sprite fetches ignore"
      : `a sprite's ${slot === 2 ? "low" : "high"} pattern plane`
    : (FETCHES[slot] ?? "").toLowerCase();
  return {
    fetch,
    latching,
    text: `${latching ? "ALE high: the address goes out and the latch keeps its low byte" : "The data comes back while the latch holds the low address byte"}, for ${what}.`,
  };
}

/**
 * The two glue chips as their dies: the decoder lit for every CPU cycle,
 * the latch for every PPU fetch.
 */
export function glueDie(
  snapshot: FrameSnapshot,
  cycle: CycleAt | undefined,
  cartridge: Cartridge,
): Die<GlueBlock> {
  const { video } = snapshot;
  const fetches = video.nametableReads + video.attributeReads + video.patternReads + video.writes;
  const range = cycle === undefined ? undefined : DECODE_RANGES[decodeRow(cycle.addr)];
  const dot = cycle === undefined ? undefined : busDot(cycle.scanline, cycle.dot, cycle.rendering);
  const block = (
    id: GlueBlock,
    title: string,
    line: string,
    lit: boolean,
    count: number,
  ): DieBlock<GlueBlock> => ({
    id,
    ...GLUE_BOXES[id],
    tone: "glue",
    title,
    lines: [line],
    lit,
    heat: heatOf(count),
    info: partInfo(id, cartridge),
    opens: false,
  });
  return {
    width: GLUE_DIE_WIDTH,
    height: GLUE_DIE_HEIGHT,
    blocks: [
      block(
        "decoder",
        "Address decoder · 74LS139",
        range === undefined ? "—" : `A15–A13 ${range.lines} → ${range.signal ?? "no select"}`,
        range !== undefined,
        snapshot.events.count,
      ),
      block(
        "latch",
        "Address latch · 74LS373",
        dot?.fetch === undefined ? "idle" : (FETCHES[dot.fetch] ?? ""),
        dot?.fetch !== undefined,
        fetches,
      ),
    ],
  };
}
