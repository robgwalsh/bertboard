import { AccessKind, type EventColumns } from "./events";

/** The bytes that crossed the PPU's own address bus in a frame (`nes_core::VideoTraffic`). */
export interface VideoTraffic {
  /** Pattern-table bytes read from the cartridge's CHR. */
  readonly patternReads: number;
  /** Nametable entries read from VRAM: which tile goes where. */
  readonly nametableReads: number;
  /** Attribute bytes read from VRAM: which palette each area uses. */
  readonly attributeReads: number;
  /** Bytes written through `$2007`, to CHR or VRAM. */
  readonly writes: number;
}

/** Where the bytes of one frame went, on both of the console's buses. */
export interface FrameTraffic {
  /** CPU reads of the cartridge: opcodes, operands and data. */
  readonly prgReads: number;
  /** CPU and sprite DMA reads of work RAM. */
  readonly wramReads: number;
  readonly wramWrites: number;
  /** CPU reads of the PPU's registers, `$2000`–`$3FFF`. */
  readonly ppuReads: number;
  /** CPU writes to the PPU's registers. */
  readonly ppuWrites: number;
  /** Bytes sprite DMA copied to OAM. */
  readonly oamDmaBytes: number;
  /** Sample bytes the DMC fetched. */
  readonly dmcBytes: number;
  /** CPU accesses of the APU's registers. */
  readonly apuAccesses: number;
  /** Controller reads and strobe writes. */
  readonly controllerAccesses: number;
  /** Times the CPU took the NMI. */
  readonly nmis: number;
  /** Whether the PPU drew any of the frame. */
  readonly rendering: boolean;
  /** The PPU's own bus. */
  readonly video: VideoTraffic;
}

const NMI_VECTOR = 0xfffa;
const OAM_DMA = 0x4014;
const CONTROLLER_1 = 0x4016;
const CONTROLLER_2 = 0x4017;
const CARTRIDGE_START = 0x4020;

/** Where a CPU-side byte went: which of the counts it adds to. */
type Destination = Exclude<keyof FrameTraffic, "nmis" | "rendering" | "video">;

/**
 * Which count a read or write of `addr` by the CPU (or by sprite DMA, which
 * reads through the CPU's bus) adds to, or undefined for open bus.
 */
function destination(addr: number, write: boolean): Destination | undefined {
  if (addr < 0x2000) {
    return write ? "wramWrites" : "wramReads";
  }
  if (addr < 0x4000) {
    return write ? "ppuWrites" : "ppuReads";
  }
  if (addr === OAM_DMA) {
    return write ? "oamDmaBytes" : undefined;
  }
  if (addr === CONTROLLER_1 || (addr === CONTROLLER_2 && !write)) {
    return "controllerAccesses";
  }
  if (addr < 0x4018) {
    return write || addr === 0x4015 ? "apuAccesses" : undefined;
  }
  if (addr >= CARTRIDGE_START && !write) {
    return "prgReads";
  }
  return undefined;
}

/** Adds up where every byte of a frame went. */
export function frameTraffic(events: EventColumns, video: VideoTraffic): FrameTraffic {
  const counts: Record<Destination, number> = {
    prgReads: 0,
    wramReads: 0,
    wramWrites: 0,
    ppuReads: 0,
    ppuWrites: 0,
    oamDmaBytes: 0,
    dmcBytes: 0,
    apuAccesses: 0,
    controllerAccesses: 0,
  };
  let nmis = 0;
  let rendering = false;

  for (let i = 0; i < events.count; i++) {
    const addr = events.addrs[i] ?? 0;
    const kind = events.kinds[i] ?? AccessKind.Read;
    rendering ||= events.rendering[i] === 1;
    let counted: Destination | undefined;
    switch (kind) {
      case AccessKind.OamHalted:
      case AccessKind.DmcHalted:
        // The CPU waits for the DMA unit, and no byte moves.
        break;
      case AccessKind.OamWrite:
        counted = "oamDmaBytes";
        break;
      case AccessKind.DmcRead:
        counted = "dmcBytes";
        break;
      case AccessKind.Write:
        // The $4014 write only names the page; the copy is counted byte by byte.
        counted = addr === OAM_DMA ? undefined : destination(addr, true);
        break;
      default:
        if (kind === AccessKind.Read && addr === NMI_VECTOR) {
          nmis++;
        }
        counted = destination(addr, false);
    }
    if (counted !== undefined) {
      counts[counted]++;
    }
  }
  return { ...counts, nmis, rendering, video };
}

/** No traffic at all, as before a program runs. */
export const NO_VIDEO_TRAFFIC: VideoTraffic = {
  patternReads: 0,
  nametableReads: 0,
  attributeReads: 0,
  writes: 0,
};
