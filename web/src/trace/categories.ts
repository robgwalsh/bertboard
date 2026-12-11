import { AccessKind, type EventColumns } from "./events";

/**
 * What an event means to a game programmer, which decides its colour in the
 * views. Ordered from most to least notable.
 */
export const Category = {
  /** The CPU fetching the NMI vector: the start of the vblank handler. */
  Nmi: 0,
  /** Sprite DMA: the `$4014` write, the copy, and the CPU halted for it. */
  SpriteDma: 1,
  /** Sample DMA: the DMC channel fetching a sample byte, and the CPU halted for it. */
  SampleDma: 2,
  /** `$2007` (PPUDATA) reads and writes: video memory traffic. */
  PpuData: 3,
  /** The other PPU registers: control, mask, status, scroll and address. */
  Ppu: 4,
  /** Controller strobes and reads at `$4016`/`$4017`. */
  Controller: 5,
  /** Sound registers: channel settings, `$4015` and the frame counter. */
  Apu: 6,
  /** Writes to `$8000`–`$FFFF`: the cartridge's registers, which switch banks. */
  Mapper: 7,
  /** Everything else: fetching code and reading or writing RAM and ROM. */
  Cpu: 8,
} as const;

export type Category = (typeof Category)[keyof typeof Category];

export const CATEGORY_COUNT = 9;

/** Whether `value`, such as a byte from {@link FrameSummary.categories}, is a category. */
export function isCategory(value: number): value is Category {
  return Number.isInteger(value) && value >= 0 && value < CATEGORY_COUNT;
}

const NMI_VECTOR = 0xfffa;
const OAM_DMA = 0x4014;
const APU_STATUS = 0x4015;
const CONTROLLER_1 = 0x4016;
const CONTROLLER_2 = 0x4017;
const PRG_ROM_START = 0x8000;

/** The category of one bus event. */
export function categorize(addr: number, kind: number): Category {
  switch (kind) {
    case AccessKind.OamHalted:
    case AccessKind.OamRead:
    case AccessKind.OamWrite:
      return Category.SpriteDma;
    case AccessKind.DmcHalted:
    case AccessKind.DmcRead:
      return Category.SampleDma;
  }
  if (addr >= 0x2000 && addr <= 0x3fff) {
    return (addr & 7) === 7 ? Category.PpuData : Category.Ppu;
  }
  if (addr === NMI_VECTOR && kind === AccessKind.Read) {
    return Category.Nmi;
  }
  if (addr === OAM_DMA) {
    return Category.SpriteDma;
  }
  if (addr === CONTROLLER_1 || (addr === CONTROLLER_2 && kind !== AccessKind.Write)) {
    return Category.Controller;
  }
  if (addr === APU_STATUS || (addr >= 0x4000 && addr <= 0x4017 && kind === AccessKind.Write)) {
    return Category.Apu;
  }
  if (addr >= PRG_ROM_START && kind === AccessKind.Write) {
    return Category.Mapper;
  }
  return Category.Cpu;
}

/** The first scanline of vertical blank. */
export const VBLANK_LINE = 241;
/** The pre-render scanline, the last of the frame. */
export const PRE_RENDER_LINE = 261;

/** What happened in one frame, for the views. */
export interface FrameSummary {
  /** The category of each event. */
  readonly categories: Uint8Array;
  /**
   * Events that touch video memory while the PPU is drawing: OAM, VRAM
   * address or data accesses with rendering on, outside vertical blank. On
   * hardware these corrupt the picture or the scroll.
   */
  readonly spills: readonly number[];
}

/** Whether the PPU owns its memory at this beam position, if rendering is on. */
function rendersAt(scanline: number): boolean {
  return scanline < VBLANK_LINE - 1 || scanline === PRE_RENDER_LINE;
}

/** Classifies every event of a frame and finds those that would glitch the picture. */
export function summarize(events: EventColumns): FrameSummary {
  const categories = new Uint8Array(events.count);
  const spills: number[] = [];

  for (let i = 0; i < events.count; i++) {
    const addr = events.addrs[i] ?? 0;
    const kind = events.kinds[i] ?? 0;
    const scanline = events.scanlines[i] ?? 0;
    categories[i] = categorize(addr, kind);
    const register = addr & 7;
    const touchesVideoMemory =
      addr >= 0x2000 &&
      addr <= 0x3fff &&
      (register === 7 || ((register === 4 || register === 6) && kind === AccessKind.Write));
    if (touchesVideoMemory && events.rendering[i] === 1 && rendersAt(scanline)) {
      spills.push(i);
    }
  }

  return { categories, spills };
}
