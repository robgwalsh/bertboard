import type { Cartridge } from "../emulator";
import { AccessKind } from "../trace/events";
import type { FrameTraffic } from "../trace/traffic";
import type { PinSignal } from "./cartridge-connector";

/** The wires the Mainboard X-ray draws, each a path that bytes really take. */
export const WIRES = [
  "prg",
  "wram",
  "decoder",
  "registers",
  "dma",
  "nmi",
  "latch",
  "chr",
  "vram",
  "pads",
  "audio",
  "video",
] as const;

export type Wire = (typeof WIRES)[number];

/** The chips on the board and the cartridge. */
export type BoardChip =
  "cpu" | "ppu" | "prg" | "chr" | "mapper" | "wram" | "vram" | "decoder" | "latch";

/** The controllers plugged into ports 1 and 2, each with its shift register inside. */
export type Pad = "pad1" | "pad2";

/** Every part the schematic draws. */
export type Chip = BoardChip | Pad;

/** How busy one wire was in a frame. */
export interface WireLoad {
  /** Bytes that crossed it (for the NMI line, times it fired). */
  readonly bytes: number;
  /** How brightly to draw it, from 0 (idle) to 1 (as busy as a wire gets). */
  readonly level: number;
}

/** Pixels in a picture: the video output while the PPU draws. */
const PIXELS = 256 * 240;
/** About the most bytes a wire carries in a frame: the PPU's fetches through its latch. */
const BUSIEST = 40_000;

/**
 * How brightly to draw a wire carrying `bytes`. Traffic spans four orders of
 * magnitude, from a dozen controller reads to tens of thousands of fetches,
 * so brightness follows its logarithm, and any traffic at all shows.
 */
export function wireLevel(bytes: number): number {
  if (bytes <= 0) {
    return 0;
  }
  return Math.min(0.25 + (0.75 * Math.log10(1 + bytes)) / Math.log10(1 + BUSIEST), 1);
}

/** Each wire's load in a frame. */
export function wireLoads(traffic: FrameTraffic): Record<Wire, WireLoad> {
  const { video } = traffic;
  const ppuFetches = video.patternReads + video.nametableReads + video.attributeReads;
  const registerBytes = traffic.ppuReads + traffic.ppuWrites;
  const bytes: Record<Wire, number> = {
    prg: traffic.prgReads + traffic.dmcBytes,
    wram: traffic.wramReads + traffic.wramWrites,
    decoder: registerBytes,
    registers: registerBytes,
    dma: traffic.oamDmaBytes,
    nmi: traffic.nmis,
    latch: ppuFetches + video.writes,
    chr: video.patternReads,
    vram: video.nametableReads + video.attributeReads,
    pads: traffic.controllerAccesses,
    audio: traffic.apuAccesses + traffic.dmcBytes,
    video: traffic.rendering ? PIXELS : 0,
  };
  const load = (wire: Wire): WireLoad => ({
    bytes: bytes[wire],
    // The NMI line carries no bytes: it is lit if it fired at all.
    level: wire === "nmi" ? Math.min(bytes[wire], 1) : wireLevel(bytes[wire]),
  });
  return {
    prg: load("prg"),
    wram: load("wram"),
    decoder: load("decoder"),
    registers: load("registers"),
    dma: load("dma"),
    nmi: load("nmi"),
    latch: load("latch"),
    chr: load("chr"),
    vram: load("vram"),
    pads: load("pads"),
    audio: load("audio"),
    video: load("video"),
  };
}

/** The path one bus cycle took across the board, and what it did. */
export interface CycleRoute {
  readonly wires: readonly Wire[];
  readonly chips: readonly Chip[];
  readonly text: string;
  /** The cartridge connector's signals the cycle used, if it reached the cartridge. */
  readonly signals: readonly PinSignal[];
}

/** A route before it is known which of the cartridge's pins it used. */
type Route = Omit<CycleRoute, "signals">;

const NMI_VECTOR = 0xfffa;
const CONTROLLER_1 = 0x4016;
const CONTROLLER_2 = 0x4017;
const CARTRIDGE_START = 0x4020;
const PRG_RAM_START = 0x6000;
const PRG_ROM_START = 0x8000;

function hex(value: number, digits: number): string {
  return value.toString(16).toUpperCase().padStart(digits, "0");
}

/**
 * Whether a CPU write to `addr` reaches `board`'s registers: most boards
 * decode `$8000`–`$FFFF`, and a few the space below.
 */
export function reachesRegisters(board: string, addr: number): boolean {
  switch (board) {
    case "NINA-001":
      return addr >= 0x7ffd && addr <= 0x7fff;
    case "NINA-03/06":
      return (addr & 0xe100) === 0x4100;
    case "NROM":
      return false;
    default:
      return addr >= 0x8000;
  }
}

/**
 * The cartridge connector's signals a CPU cycle at `addr` that reaches the
 * cartridge uses: the address, the data, read or write, and the clock, and
 * /ROMSEL, which the console pulls low for $8000–$FFFF.
 */
export function cartridgeSignals(addr: number): readonly PinSignal[] {
  const bus: readonly PinSignal[] = ["cpu-address", "cpu-data", "cpu-rw", "m2"];
  return addr >= PRG_ROM_START ? [...bus, "romsel"] : bus;
}

/**
 * The route of one bus cycle: the wires and chips it used, a sentence
 * saying what happened, and the cartridge's pins it used. `name` is the
 * address's register or label, if known.
 */
export function cycleRoute(
  addr: number,
  kind: number,
  data: number,
  name: string | undefined,
  cartridge: Pick<Cartridge, "board" | "bankingChip">,
): CycleRoute {
  const route = routeOf(addr, kind, data, name, cartridge);
  return { ...route, signals: route.wires.includes("prg") ? cartridgeSignals(addr) : [] };
}

function routeOf(
  addr: number,
  kind: number,
  data: number,
  name: string | undefined,
  cartridge: Pick<Cartridge, "board" | "bankingChip">,
): Route {
  const where = `$${hex(addr, 4)}${name === undefined ? "" : ` (${name})`}`;
  const byte = `$${hex(data, 2)}`;
  switch (kind) {
    case AccessKind.OamHalted:
      return { wires: [], chips: ["cpu"], text: "The CPU waits, halted while sprite DMA runs." };
    case AccessKind.DmcHalted:
      return {
        wires: [],
        chips: ["cpu"],
        text: "The CPU waits, halted while sample DMA fetches a byte for the DMC.",
      };
    case AccessKind.OamWrite:
      return {
        wires: ["dma"],
        chips: ["cpu", "ppu"],
        text: `Sprite DMA writes ${byte} to OAM through OAMDATA.`,
      };
    case AccessKind.DmcRead:
      return {
        wires: ["prg", "audio"],
        chips: ["cpu", "prg"],
        text: `Sample DMA fetches ${byte} from ${where} for the DMC.`,
      };
  }

  const write = kind === AccessKind.Write;
  const who = kind === AccessKind.OamRead ? "Sprite DMA" : "The CPU";
  const verb = write
    ? `writes ${byte} to`
    : kind === AccessKind.OpcodeFetch
      ? "fetches an opcode from"
      : "reads";
  const does = `${who} ${verb}`;

  if (addr < 0x2000) {
    return { wires: ["wram"], chips: ["cpu", "wram"], text: `${does} ${where} in work RAM.` };
  }
  if (addr < 0x4000) {
    return {
      wires: ["decoder", "registers"],
      chips: ["cpu", "decoder", "ppu"],
      text: `${does} the PPU at ${where}.`,
    };
  }
  if (addr === CONTROLLER_1 && write) {
    return {
      wires: ["pads"],
      chips: ["cpu", "pad1", "pad2"],
      text: `${does} ${where}, the strobe of both controllers.`,
    };
  }
  if (addr === CONTROLLER_1 || (addr === CONTROLLER_2 && !write)) {
    const player = addr === CONTROLLER_1 ? 1 : 2;
    return {
      wires: ["pads"],
      chips: ["cpu", player === 1 ? "pad1" : "pad2"],
      text: `${does} controller ${String(player)} at ${where}.`,
    };
  }
  if (addr < CARTRIDGE_START) {
    return {
      wires: [],
      chips: ["cpu"],
      text: `${does} ${where}, inside the 2A03: its APU and DMA registers.`,
    };
  }
  const register = write && reachesRegisters(cartridge.board, addr);
  if (register && addr < PRG_ROM_START) {
    const ram = addr >= PRG_RAM_START ? ", and to the RAM beneath it" : "";
    return {
      wires: ["prg"],
      chips: ["cpu", "mapper"],
      text: `${does} ${where}, a register of the cartridge's ${cartridge.bankingChip ?? "board"}${ram}.`,
    };
  }
  if (addr < PRG_RAM_START) {
    return {
      wires: ["prg"],
      chips: ["cpu"],
      text: `${does} ${where}, where nothing on a ${cartridge.board} board answers.`,
    };
  }
  if (addr < PRG_ROM_START) {
    return { wires: ["prg"], chips: ["cpu"], text: `${does} ${where} in the cartridge's RAM.` };
  }
  if (write) {
    const chip = register ? cartridge.bankingChip : undefined;
    return chip === undefined
      ? {
          wires: ["prg"],
          chips: ["cpu", "prg"],
          text: `${does} ${where} on the cartridge, which ${cartridge.board} ignores.`,
        }
      : {
          wires: ["prg"],
          chips: ["cpu", "mapper"],
          text: `${does} ${where}, a register of the cartridge's ${chip}.`,
        };
  }
  if (addr === NMI_VECTOR && kind === AccessKind.Read) {
    return {
      wires: ["prg", "nmi"],
      chips: ["cpu", "ppu", "prg"],
      text: "The CPU fetches the NMI vector: the PPU has signalled vertical blank.",
    };
  }
  return { wires: ["prg"], chips: ["cpu", "prg"], text: `${does} ${where} in PRG-ROM.` };
}
