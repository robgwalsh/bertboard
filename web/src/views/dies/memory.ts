/**
 * Work RAM as the Hardware panel draws it: its die, a 6116 SRAM
 * (`sram-floorplan.ts`), with each 256-byte page a band of the cell array
 * named for what games use it for, and the 2 KiB byte by byte, with the
 * frame's reads and writes of each.
 *
 * - https://www.nesdev.org/wiki/CPU_memory_map
 * - https://www.nesdev.org/wiki/Stack
 */

import type { FrameSnapshot } from "../../emulator";
import { AccessKind } from "../../trace/events";
import { dollar, heatOf, type CycleAt, type Die, type DieBlock } from "./die";
import { SRAM_DIE_HEIGHT, SRAM_DIE_WIDTH, pageBand } from "./sram-floorplan";

export const RAM_SIZE = 0x800;
const RAM_END = 0x2000;
const OAM_DMA = 0x4014;

/** A 256-byte page of work RAM, a band of the die's array. */
export type MemoryBlock = `page${0 | 1 | 2 | 3 | 4 | 5 | 6 | 7}`;

/** The eight pages, in order. */
export const PAGES: readonly MemoryBlock[] = [
  "page0",
  "page1",
  "page2",
  "page3",
  "page4",
  "page5",
  "page6",
  "page7",
];

/** How often the frame read and wrote each byte of work RAM. */
export interface RamUse {
  readonly reads: Uint32Array;
  readonly writes: Uint32Array;
}

/** Counts the frame's reads and writes of each byte of work RAM, through any mirror. */
export function ramUse(snapshot: FrameSnapshot): RamUse {
  const reads = new Uint32Array(RAM_SIZE);
  const writes = new Uint32Array(RAM_SIZE);
  const { events } = snapshot;
  for (let i = 0; i < events.count; i++) {
    const addr = events.addrs[i] ?? 0;
    if (addr >= RAM_END) {
      continue;
    }
    const byte = addr % RAM_SIZE;
    switch (events.kinds[i]) {
      case AccessKind.Write:
        writes[byte] = (writes[byte] ?? 0) + 1;
        break;
      case AccessKind.Read:
      case AccessKind.OpcodeFetch:
      case AccessKind.OamRead:
        reads[byte] = (reads[byte] ?? 0) + 1;
        break;
      default:
        break;
    }
  }
  return { reads, writes };
}

/** The page of work RAM the frame's last sprite DMA copied, if it copied one from RAM. */
export function spritePage(snapshot: FrameSnapshot): number | undefined {
  const { events } = snapshot;
  for (let i = events.count - 1; i >= 0; i--) {
    if (events.addrs[i] === OAM_DMA && events.kinds[i] === AccessKind.Write) {
      const page = events.data[i] ?? 0;
      return page < RAM_END >> 8 ? page % 8 : undefined;
    }
  }
  return undefined;
}

/** The page the byte at `offset` of work RAM is in. */
export function pageOf(offset: number): MemoryBlock {
  return PAGES[(offset >> 8) & 7] ?? "page0";
}

/** Where page `block` starts: its number times 256. */
export function pageStart(block: MemoryBlock): number {
  return PAGES.indexOf(block) << 8;
}

/** Rows of 16 bytes from `start`, for a hex dump. */
export function hexRows(
  ram: Uint8Array,
  start: number,
  length: number,
): { readonly address: number; readonly bytes: readonly number[] }[] {
  return Array.from({ length: Math.ceil(length / 16) }, (_, row) => {
    const address = start + row * 16;
    return { address, bytes: Array.from(ram.subarray(address, address + 16)) };
  });
}

/** What games keep in page `page`, by the 6502's and the PPU's conventions. */
function pageUse(page: number, sprites: number | undefined, stackPointer: number) {
  const start = page << 8;
  const range = `${dollar(start, 4)}–${dollar(start | 0xff, 4)}`;
  if (page === 0) {
    return {
      title: "Zero page",
      line: range,
      info: {
        name: "Zero page",
        part: range,
        paragraphs: [
          "The first 256 bytes, which instructions can reach with a one-byte address: shorter and a cycle faster. Games keep their busiest variables and their pointers here.",
        ],
        facts: [],
      },
    };
  }
  if (page === 1) {
    return {
      title: "Stack",
      line: `S → ${dollar(0x100 + stackPointer, 4)}`,
      info: {
        name: "Stack",
        part: range,
        paragraphs: [
          "Page 1 is the stack: JSR and interrupts push return addresses here, PHA and PHP push A and P. It grows down from $01FF; S points at the next free byte.",
        ],
        facts: [],
      },
    };
  }
  if (page === sprites) {
    return {
      title: "Sprite page",
      line: range,
      info: {
        name: "Sprite page",
        part: `${range}, copied to OAM by sprite DMA`,
        paragraphs: [
          "Games build next frame's sprite list in a page of RAM, then copy it to the PPU's OAM with one write to $4014. This is the page the frame's sprite DMA copied.",
        ],
        facts: [],
      },
    };
  }
  return {
    title: `Page ${String(page)}`,
    line: range,
    info: {
      name: `Page ${String(page)}`,
      part: range,
      paragraphs: [
        "Game state, buffers and tables: whatever the program keeps. The 2 KiB repeat four times up to $1FFF, so $0800 is $0000 again.",
      ],
      facts: [],
    },
  };
}

/** Work RAM as its die: each page a band of the array, lit when the selected cycle reached it. */
export function memoryDie(
  snapshot: FrameSnapshot,
  cycle: CycleAt | undefined,
  use: RamUse,
  stackPointer: number,
): Die<MemoryBlock> {
  const sprites = spritePage(snapshot);
  const totals = new Uint32Array(8);
  for (let offset = 0; offset < RAM_SIZE; offset++) {
    totals[offset >> 8] =
      (totals[offset >> 8] ?? 0) + (use.reads[offset] ?? 0) + (use.writes[offset] ?? 0);
  }
  const reached =
    cycle !== undefined && cycle.addr < RAM_END && cycle.kind !== AccessKind.OamWrite
      ? pageOf(cycle.addr % RAM_SIZE)
      : undefined;
  return {
    width: SRAM_DIE_WIDTH,
    height: SRAM_DIE_HEIGHT,
    blocks: PAGES.map((id, page): DieBlock<MemoryBlock> => {
      const { title, line, info } = pageUse(page, sprites, stackPointer);
      const total = totals[page] ?? 0;
      return {
        id,
        ...pageBand(page),
        tone: "wram",
        title,
        lines: [`${line} · ${total.toLocaleString("en-US")} accesses`],
        lit: reached === id,
        heat: heatOf(total),
        info,
        opens: false,
      };
    }),
  };
}
