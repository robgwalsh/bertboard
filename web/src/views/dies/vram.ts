/**
 * Video RAM as the Hardware panel draws it: the console's second 6116
 * (`sram-floorplan.ts`), whose 2 KiB hold two screens of nametable, each
 * 960 tile numbers and 64 attribute bytes. The cartridge drives the chip's
 * A10, so A10 picks the screen: screen A is the array's top half, B its
 * bottom half.
 *
 * - https://www.nesdev.org/wiki/PPU_nametables
 * - https://www.nesdev.org/wiki/Mirroring
 */

import type { NametablePage } from "../../chip-state";
import type { FrameSnapshot } from "../../emulator";
import { screenSlots } from "./cartridge";
import { dollar, heatOf, type CycleAt, type Die, type DieBlock } from "./die";
import { busDot } from "./glue";
import { SRAM_DIE_HEIGHT, SRAM_DIE_WIDTH, pageBand } from "./sram-floorplan";

/** A screen of the console's nametable memory: half its RAM. */
export type VramBlock = "screen-a" | "screen-b";

const SCREENS: readonly (readonly [VramBlock, string])[] = [
  ["screen-a", "A"],
  ["screen-b", "B"],
];

/** The nametables, as `$2000`… addresses, that show screen `slot`, joined for a line. */
function shownAt(pages: readonly NametablePage[], slot: string): string {
  const at = screenSlots(pages).flatMap((shown, index) =>
    shown === slot ? [dollar(0x2000 + index * 0x400, 4)] : [],
  );
  return at.length === 0 ? "not shown" : `at ${at.join(" ")}`;
}

/**
 * The screen the selected cycle reached, if it reached the console's own:
 * a nametable or attribute fetch while rendering, or a `$2007` access of
 * `$2000`–`$2FFF`, either at the address in `v` (as the cycle's
 * instruction left it).
 */
export function screenReached(
  cycle: CycleAt,
  v: number,
  pages: readonly NametablePage[],
): VramBlock | undefined {
  const fetch = busDot(cycle.scanline, cycle.dot, cycle.rendering).fetch;
  const port = cycle.addr >= 0x2000 && cycle.addr < 0x4000 && (cycle.addr & 7) === 7;
  const nametables = (v & 0x3fff) >= 0x2000 && (v & 0x3fff) < 0x3f00;
  if (fetch !== 0 && fetch !== 1 && !(port && nametables)) {
    return undefined;
  }
  const slot = screenSlots(pages)[(v >> 10) & 3];
  return SCREENS.find(([, name]) => name === slot)?.[0];
}

/** What the video RAM view needs. */
export interface VramInput {
  readonly snapshot: FrameSnapshot;
  readonly cycle: CycleAt | undefined;
  readonly v: number;
  readonly pages: readonly NametablePage[];
}

/**
 * Video RAM as its die: each screen half the array, lit when the selected
 * cycle reached it. Both glow with the frame's nametable and attribute
 * fetches, which one count holds for the two, unless the cartridge shows a
 * screen nowhere.
 */
export function vramDie({ snapshot, cycle, v, pages }: VramInput): Die<VramBlock> {
  const reached = cycle === undefined ? undefined : screenReached(cycle, v, pages);
  const fetches = snapshot.video.nametableReads + snapshot.video.attributeReads;
  return {
    width: SRAM_DIE_WIDTH,
    height: SRAM_DIE_HEIGHT,
    blocks: SCREENS.map(([id, slot], half): DieBlock<VramBlock> => {
      const top = pageBand(half * 4);
      const shown = shownAt(pages, slot);
      return {
        id,
        ...top,
        height: top.height * 4,
        tone: "ppu",
        title: `Screen ${slot}`,
        lines: [
          `${dollar(half * 0x400, 3)}–${dollar(half * 0x400 + 0x3ff, 3)} of the chip`,
          `shown ${shown}`,
          "960 tiles · 64 attribute bytes",
        ],
        lit: reached === id,
        heat: shown === "not shown" ? 0 : heatOf(fetches),
        info: {
          name: `Screen ${slot}`,
          part: `half the console's video RAM, A10 = ${String(half)}`,
          paragraphs: [
            "One screen of tiles: 32 × 30 tile numbers, a byte each, then 64 attribute bytes that give each 2 × 2-tile square its palette. The cartridge wires the chip's A10, so it decides which of the four nametables the PPU addresses show this screen.",
          ],
          facts: [{ label: "Shown", value: shown }],
        },
        opens: false,
      };
    }),
  };
}
