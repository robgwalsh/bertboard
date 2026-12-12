/**
 * The Hardware panel's drawing of the console's mainboard, the NES-CPU-07,
 * to scale: every part the board has is where Evan-Amos's photograph of one
 * has it, and as big, scaled by one factor from what was traced from the
 * photograph (`views/traced/nes-cpu-07.ts`, from
 * `scripts/boards/nes-cpu-07.json`, drawn by `traced-board.ts`), and so are
 * its copper, pads, printing and small parts. The cartridge in its connector and the controllers above the board,
 * which the photograph does not show, are the drawing's own, and so are the
 * wires: the paths the views need, not the board's copper. The controllers
 * hang off their ports above it all, at negative heights, so the board's own
 * places start at 0.
 */

import type { BoardFrame } from "./board-diagram";
import type { Box, Tone } from "./dies/die";
import { MAX_NOTES, MAX_LINES } from "./pads-view";
import { pathOf, tenths, type Point, type SmdColour, type TracedBlob } from "./board-trace";
import {
  drawTraced,
  passiveBox,
  type DrawnLabel,
  type DrawnTrack,
  type Passive,
} from "./traced-board";
import { MAIN_TRACED, RF_TRACED } from "./traced/nes-cpu-07";
import { WIRES, type BoardChip, type Wire } from "./xray-model";

/**
 * The NES-CPU-07 as traced from Evan-Amos's photograph, drawn to scale: its
 * top left corner at (16, 16) and 884 units wide. The RF modulator's
 * region shares the photograph, so its places are found as well.
 */
export const MAINBOARD = drawTraced(MAIN_TRACED, { left: 16, top: 16, width: 884 }, [RF_TRACED]);
const TRACED = MAINBOARD;

/** How many of the drawing's units one of the photograph's pixels is: one factor for everything. */
export const PHOTO_SCALE = TRACED.scale;

/** A point of the photograph, where the drawing draws it. */
export const toBoard = TRACED.toBoard;

const tenth = (value: number) => Math.round(value * 10) / 10;

/** Where the drawing draws the part the photograph's place `name` is. */
export const placed = TRACED.placed;

/** Where the drawing draws the photograph's mark `name`. */
const marked = TRACED.marked;

/** The drawing's width, in its own units: the board, and the RF modulator's jacks beyond its edge. */
export const BOARD_WIDTH = 1036;

/** The mainboard itself. */
export const PCB: Box = placed("board");

/** A part with a body and two rows of pins, or pins on all four sides. */
export interface Package extends Box {
  /** Pins along each long side; a square package has them on all four. */
  readonly pins: number;
  readonly square?: boolean;
}

/** One of the chips the views open, as the board draws it. */
export interface ChipShape extends Package {
  readonly tone: Tone;
  /** What the part is, in a word or two. */
  readonly title: string;
  /** Smaller lines under the title: its part number, and what it holds. */
  readonly details: readonly string[];
  readonly big?: boolean;
  /** The part number moulded on the real package, printed small in its corner. */
  readonly marking?: string;
}

/** The cartridge connector along the bottom edge: 72 pins, 36 a side. */
export const SLOT: Box = placed("slot");
/**
 * What the connector shows of its pins: the mouth where its contacts are,
 * the bands under it naming the top row's pins and then the bottom row's,
 * and the size of those names.
 */
export const SLOT_PINOUT = (() => {
  const mouth = { x: SLOT.x + 10, y: SLOT.y + 18, width: SLOT.width - 20, height: 14 };
  const foot = mouth.y + mouth.height;
  return { mouth, bands: { front: foot + 5, back: foot + 22 }, band: 3, name: 6.5 } as const;
})();
/** The slit a cartridge goes into, under the names of the bottom row's pins. */
export const SLOT_THROAT: Box = {
  x: SLOT.x + 20,
  y: SLOT_PINOUT.bands.back + SLOT_PINOUT.band + SLOT_PINOUT.name + 5,
  width: SLOT.width - 40,
  height: 6,
};
/** The cartridge in it: its board where it comes out of the throat, over the connector's foot. */
export const CARTRIDGE: Box = {
  x: SLOT.x + 24,
  y: SLOT_THROAT.y + SLOT_THROAT.height,
  width: SLOT.width - 48,
  height: 128,
};

/**
 * The cartridge's parts, as the Board Library lays a board out: a row by
 * the connector (program ROM over the CPU's pins, the banking chips, then
 * character memory over the PPU's) and a row beneath it (RAM and battery,
 * sound, lockout), with the board's name printed under them. How far they
 * stand in from the cartridge's sides and apart, how far below the
 * connector, and how tall each row is.
 */
const CART_LAYOUT = { inset: 18, gap: 12, below: 14, row: 54, rowGap: 8, farRow: 28, rom: 144 };

function cartridgeFrame(): BoardFrame {
  const { inset, gap, below, row, rowGap, farRow, rom } = CART_LAYOUT;
  const left = CARTRIDGE.x + inset;
  const right = CARTRIDGE.x + CARTRIDGE.width - inset;
  const columns = {
    prg: { x: left, width: rom },
    banking: { x: left + rom + gap, width: right - left - 2 * (rom + gap) },
    chr: { x: right - rom, width: rom },
  };
  const near = { y: CARTRIDGE.y + below, height: row };
  const far = { y: near.y + row + rowGap, height: farRow };
  return {
    board: CARTRIDGE,
    tab: {
      x: CARTRIDGE.x + 12,
      y: SLOT_PINOUT.mouth.y,
      width: CARTRIDGE.width - 24,
      height: CARTRIDGE.y - SLOT_PINOUT.mouth.y,
    },
    zones: {
      prg: { ...columns.prg, ...near },
      banking: { ...columns.banking, ...near },
      chr: { ...columns.chr, ...near },
      memory: { ...columns.prg, ...far },
      sound: { ...columns.banking, ...far },
      lockout: { ...columns.chr, ...far },
    },
    edge: "top",
  };
}

/** Where the cartridge's parts go, the connector along its top. */
export const CARTRIDGE_FRAME: BoardFrame = cartridgeFrame();

const { prg: PRG_ZONE, banking: BANKING_ZONE, chr: CHR_ZONE } = CARTRIDGE_FRAME.zones;

export const CHIP_SHAPES: Readonly<Record<BoardChip, ChipShape>> = {
  prg: {
    ...PRG_ZONE,
    pins: 14,
    tone: "cpu",
    title: "Program ROM",
    details: ["PRG-ROM"],
  },
  chr: {
    ...CHR_ZONE,
    pins: 14,
    tone: "ppu",
    title: "Tile ROM",
    details: ["CHR-ROM"],
  },
  mapper: {
    x: BANKING_ZONE.x + (BANKING_ZONE.width - BANKING_ZONE.height) / 2,
    y: BANKING_ZONE.y,
    width: BANKING_ZONE.height,
    height: BANKING_ZONE.height,
    pins: 8,
    square: true,
    tone: "glue",
    title: "Mapper",
    details: [],
  },
  cpu: {
    ...placed("cpu"),
    pins: 20,
    tone: "cpu",
    title: "CPU",
    details: ["RP2A03 · 1.79 MHz", "with the APU: sound"],
    big: true,
    marking: "RP2A03G",
  },
  ppu: {
    ...placed("ppu"),
    pins: 20,
    tone: "ppu",
    title: "PPU",
    details: ["RP2C02 · 5.37 MHz", "graphics"],
    big: true,
    marking: "RP2C02G-0",
  },
  wram: {
    ...placed("wram"),
    pins: 12,
    tone: "wram",
    title: "Work RAM",
    details: ["2 KiB · $0000–07FF"],
  },
  decoder: {
    ...placed("decoder"),
    pins: 8,
    tone: "glue",
    title: "Decoder",
    details: ["74LS139"],
  },
  latch: {
    ...placed("latch"),
    pins: 10,
    tone: "glue",
    title: "Latch",
    details: ["74LS373"],
  },
  vram: {
    ...placed("vram"),
    pins: 12,
    tone: "ppu",
    title: "Video RAM",
    details: ["2 KiB · nametables"],
  },
};

/** One line of a chip's lettering: its type size, and its baseline down from the chip's top. */
export interface LetterLine {
  readonly size: number;
  readonly y: number;
}

/** A chip's title and detail lines, sized to fit inside its package. */
export interface Lettering {
  readonly title: LetterLine;
  readonly details: readonly LetterLine[];
}

/** The board's monospaced face advances this much, in ems, a character. */
export const CHARACTER_ADVANCE = 0.6;
/** How big a chip's title and details are set when the package has room, and how small a line may go. */
const TITLE_SIZE = { big: 24, small: 14 } as const;
const DETAIL_SIZE = 11;
const SMALLEST_SIZE = 5;
/** The room kept clear inside a package's edges, across and down, and the leading between lines. */
const LETTERING_INSET = { across: 7, down: 3 } as const;
const LEADING = 1.2;

/**
 * A chip's lettering, sized to fit its package: each line at its usual size
 * if it fits across, smaller if not, then all smaller together if they are
 * too tall, and centred down the package.
 */
export function letteringOf(shape: ChipShape): Lettering {
  const across = shape.width - 2 * LETTERING_INSET.across;
  const down = shape.height - 2 * LETTERING_INSET.down;
  const fit = (text: string, size: number) =>
    Math.min(size, across / (Math.max(text.length, 1) * CHARACTER_ADVANCE));
  const sizes = [
    fit(shape.title, shape.big === true ? TITLE_SIZE.big : TITLE_SIZE.small),
    ...shape.details.map((detail) => fit(detail, DETAIL_SIZE)),
  ];
  const tall = sizes.reduce((sum, size) => sum + size * LEADING, 0);
  const shrink = Math.min(1, down / tall);
  const lines = sizes.map((size) => Math.max(SMALLEST_SIZE, tenth(size * shrink)));
  const height = lines.reduce((sum, size) => sum + size * LEADING, 0);
  let top = LETTERING_INSET.down + (down - height) / 2;
  const placedLines = lines.map((size) => {
    // A line's baseline sits a cap height and a little below its top.
    const line = { size, y: tenth(top + size * (LEADING - 0.25)) };
    top += size * LEADING;
    return line;
  });
  const [title = { size: SMALLEST_SIZE, y: 0 }, ...details] = placedLines;
  return { title, details };
}

/** Where a wire's byte count is written. */
export interface WireLabel {
  readonly x: number;
  readonly y: number;
  readonly anchor: "start" | "middle" | "end";
}

export interface WireShape {
  /** The wire's path: moves and horizontal and vertical lines only. */
  readonly d: string;
  /** Its path while the cartridge slot is empty, if it runs into the cartridge. */
  readonly empty?: string;
  /** Its path while the controllers are put away, if it runs up their cords. */
  readonly unplugged?: string;
  readonly tone: Tone;
  readonly label: WireLabel;
  /** A point on it for the selected cycle's packet. */
  readonly packet: { readonly x: number; readonly y: number };
  readonly name: string;
}

/** A pad's body: from its half's left edge, from the zone's top, and its size. */
export const PAD_INSET = 16;
const PAD_DOWN = 28;
export const PAD_WIDTH = 170;
export const PAD_HEIGHT = 74;
/** The player's name and port under each pad, and the notes under that, from the pad's bottom. */
const PLAYER_DOWN = 18;
const NOTES_DOWN = PLAYER_DOWN + 16;
export const NOTE_STRIDE = 14;
/** The controllers' zone is always as tall as its most notes need, so the board never jumps. */
export const ZONE_HEIGHT = PAD_DOWN + PAD_HEIGHT + NOTES_DOWN + (MAX_NOTES - 1) * NOTE_STRIDE + 10;
/**
 * The controllers' zone, over the board with a gap above the board's top
 * edge: its top, its two halves' left edges and its width.
 */
export const ZONE_TOP = 4 - ZONE_HEIGHT;
export const ZONE_X = 16;
export const ZONE_WIDTH = 924;
export const PORT_X = [ZONE_X, ZONE_X + ZONE_WIDTH / 2] as const;
export const PAD_Y = ZONE_TOP + PAD_DOWN;
/** The reads beside each pad: the buttons' names head the columns, then a line of cells a poll. */
export const CELLS_X = PAD_INSET + PAD_WIDTH + 16;
export const CELLS_Y = PAD_Y;
export const CELL_WIDTH = 16;
export const CELL_HEIGHT = 12;
export const CELL_STRIDE = 18;
export const LINE_STRIDE = 14;
export const LINES_Y = CELLS_Y + 14;
export const PLAYER_Y = PAD_Y + PAD_HEIGHT + PLAYER_DOWN;
export const NOTES_Y = PAD_Y + PAD_HEIGHT + NOTES_DOWN;

/** The bottom of the last line of reads, which must clear the player's name. */
export const CELLS_BOTTOM = LINES_Y + (MAX_LINES - 1) * LINE_STRIDE + CELL_HEIGHT;

/** The middle of a pad's top edge, where its cord goes in. */
function padMiddle(port: 0 | 1): number {
  return PORT_X[port] + PAD_INSET + PAD_WIDTH / 2;
}

/** The controller buffers, which the pads' wire runs through. */
export const BUFFERS: readonly [Package, Package] = [
  { ...placed("buffer1"), pins: 8 },
  { ...placed("buffer2"), pins: 8 },
];

/**
 * The controller ports' headers, where the ports' cables plug in: P4
 * (controller I) along the board's top edge, P5 (controller II) up its
 * right edge.
 */
export const PLUGS: readonly [Box, Box] = [placed("p4"), placed("p5")];

/** How far above the board's top edge the first cord runs to the board's corner. */
const CORD_EDGE_Y = 10;

/**
 * Where each pad's cord runs up past the board's right edge, and then along
 * the zone's top: the far pad's outermost and highest, so the cords cross
 * only once, by the ports.
 */
const CORD_LANES = [ZONE_TOP + 8, ZONE_TOP + 16] as const;
const CORD_X = [944, 932] as const;

const right = (box: Box) => box.x + box.width;
const bottom = (box: Box) => box.y + box.height;
const middleX = (box: Box) => box.x + box.width / 2;
const middleY = (box: Box) => box.y + box.height / 2;
const at = (value: number) => String(tenth(value));

/**
 * The lanes the wires run in, between the parts: across and down the board.
 * The controllers' wire runs along the board's left edge and then in the
 * narrow gap between the expansion port and the decoder; the audio wire
 * along the left edge and the board's foot, above the cartridge connector's
 * row of pads.
 */
const LANES = {
  left: 78,
  controllers: 212.6,
  registers: 241,
  dma: 304,
  nmiUp: 262,
  nmiDown: 350,
  nmiTurn: 340,
  foot: 500,
  footStep: 476,
  footTurn: 640,
  audioDown: 715,
  prg: 175,
  wram: 252,
  decoder: 138,
  registersDown: 470,
  latch: 530,
  vram: 470,
  chrOut: 360,
  chr: 580,
  video: 810,
  videoOut: 276,
  padsOut: 330,
  audioOut: 340,
} as const;

/**
 * The CPU's wire to the controllers: along the board's left edge and the gap
 * under the expansion port to the buffers, on to the ports' headers, and up
 * the cords into the pads' tops. The first header's cord leaves through its
 * top and runs along the board's top edge to the corner, so both cords go
 * up past the board's right edge, clear of the pads' reads. Without
 * `cords` (the controllers put away) it ends at the headers.
 */
function padsWire(cords: boolean): string {
  const [first, second] = BUFFERS;
  const [top, side] = PLUGS;
  const { cpu } = CHIP_SHAPES;
  const middle = middleX(first);
  const up = (port: 0 | 1) => `V${at(CORD_LANES[port])}H${at(padMiddle(port))}V${at(PAD_Y)}`;
  const board = [
    `M${at(cpu.x)} ${at(LANES.padsOut)}H${at(LANES.left)}V${at(LANES.controllers)}H${at(middle)}V${at(bottom(second))}`,
    `M${at(middle)} ${at(bottom(first))}V${at(second.y)}`,
    `M${at(right(first))} ${at(middleY(first))}H${at(right(top) - 4)}V${at(bottom(top))}`,
    `M${at(right(second))} ${at(middleY(second))}H${at(side.x)}`,
  ];
  const cordsUp = [
    `M${at(middleX(top))} ${at(top.y)}V${at(CORD_EDGE_Y)}H${at(CORD_X[0])}${up(0)}`,
    `M${at(right(side))} ${at(middleY(side))}H${at(CORD_X[1])}${up(1)}`,
  ];
  return (cords ? [...board, ...cordsUp] : board).join("");
}

/** The RF modulator's video and audio jacks, and its RF output. */
export const JACKS = {
  video: marked("videoJack"),
  audio: marked("audioJack"),
  rf: marked("rfJack"),
} as const;
export const JACK_RADIUS = 11;

/**
 * The cable to the television, while the console's picture is beside the
 * board: plugged into the video jack and led off the drawing's right edge,
 * where the page carries it on to the picture.
 */
export const VIDEO_CABLE = `M${String(JACKS.video.x)} ${String(JACKS.video.y)}H${String(BOARD_WIDTH)}`;

/** The region sticker. */
export const STICKER: Box = placed("sticker");

function wireShapes(): Readonly<Record<Wire, WireShape>> {
  const { cpu, ppu, decoder, latch, wram, vram, prg, chr } = CHIP_SHAPES;
  return {
    prg: {
      d: `M${at(LANES.prg)} ${at(bottom(cpu))}V${at(prg.y)}`,
      empty: `M${at(LANES.prg)} ${at(bottom(cpu))}V${at(bottom(SLOT))}`,
      tone: "cpu",
      label: { x: LANES.prg - 7, y: 440, anchor: "end" },
      packet: { x: LANES.prg, y: 436 },
      name: "CPU to cartridge",
    },
    wram: {
      d: `M${at(LANES.wram)} ${at(bottom(cpu))}V${at(wram.y)}`,
      tone: "wram",
      label: { x: LANES.wram + 7, y: 395, anchor: "start" },
      packet: { x: LANES.wram, y: 391 },
      name: "CPU to work RAM",
    },
    decoder: {
      d: `M${at(LANES.decoder)} ${at(cpu.y)}V${at(bottom(decoder))}`,
      tone: "cpu",
      label: { x: LANES.decoder + 7, y: 278, anchor: "start" },
      packet: { x: LANES.decoder, y: 274 },
      name: "CPU to address decoder",
    },
    registers: {
      d: `M${at(right(decoder))} ${at(LANES.registers)}H${at(LANES.registersDown)}V${at(ppu.y)}`,
      tone: "ppu",
      label: { x: 330, y: LANES.registers - 6, anchor: "middle" },
      packet: { x: 330, y: LANES.registers },
      name: "Decoder to PPU registers",
    },
    dma: {
      d: `M${at(right(cpu))} ${at(LANES.dma)}H${at(ppu.x)}`,
      tone: "ppu",
      label: { x: 376, y: LANES.dma - 6, anchor: "middle" },
      packet: { x: 376, y: LANES.dma },
      name: "Sprite DMA to OAM",
    },
    nmi: {
      d: `M${at(ppu.x)} ${at(LANES.nmiUp)}H${at(LANES.nmiTurn)}V${at(LANES.nmiDown)}H${at(right(cpu))}`,
      tone: "nmi",
      label: { x: 362, y: LANES.nmiDown - 6, anchor: "middle" },
      packet: { x: 330, y: LANES.nmiDown },
      name: "PPU to CPU /NMI",
    },
    latch: {
      d: `M${at(LANES.latch)} ${at(bottom(ppu))}V${at(latch.y)}`,
      tone: "ppu",
      label: { x: LANES.latch + 7, y: 334, anchor: "start" },
      packet: { x: LANES.latch, y: 327 },
      name: "PPU to address latch",
    },
    chr: {
      d: `M${at(right(latch))} ${at(LANES.chrOut)}H${at(LANES.chr)}V${at(chr.y)}`,
      empty: `M${at(right(latch))} ${at(LANES.chrOut)}H${at(LANES.chr)}V${at(bottom(SLOT))}`,
      tone: "ppu",
      label: { x: LANES.chr + 7, y: 440, anchor: "start" },
      packet: { x: LANES.chr, y: 436 },
      name: "Latch to CHR",
    },
    vram: {
      d: `M${at(LANES.vram)} ${at(bottom(latch))}V${at(vram.y)}`,
      tone: "ppu",
      label: { x: LANES.vram + 7, y: 406, anchor: "start" },
      packet: { x: LANES.vram, y: 403 },
      name: "Latch to VRAM",
    },
    pads: {
      d: padsWire(true),
      unplugged: padsWire(false),
      tone: "pads",
      label: { x: 700, y: 106, anchor: "start" },
      packet: { x: 735, y: middleY(BUFFERS[0]) },
      name: "CPU to controllers",
    },
    audio: {
      d: `M${at(cpu.x)} ${at(LANES.audioOut)}H${at(LANES.left)}V${at(LANES.foot)}H${at(LANES.footTurn)}V${at(LANES.footStep)}H${at(LANES.audioDown)}V${at(JACKS.audio.y)}H${at(JACKS.audio.x - JACK_RADIUS)}`,
      tone: "apu",
      label: { x: 400, y: LANES.foot - 6, anchor: "middle" },
      packet: { x: 400, y: LANES.foot },
      name: "Audio out",
    },
    video: {
      d: `M${at(right(ppu))} ${at(LANES.videoOut)}H${at(LANES.video)}V${at(JACKS.video.y)}H${at(JACKS.video.x - JACK_RADIUS)}`,
      tone: "ppu",
      label: { x: LANES.video + 7, y: 380, anchor: "start" },
      packet: { x: LANES.video, y: 380 },
      name: "Video out",
    },
  };
}

export const WIRE_SHAPES: Readonly<Record<Wire, WireShape>> = wireShapes();

/** The board's parts that have no view of their own, but explain themselves. */
export type SupportPart = "crystal" | "expansion" | "buffers" | "cic" | "slot" | "rf";

/** A small logic chip of the board's own, with its part number printed on it. */
export interface LogicChip extends Package {
  readonly label: string;
  /** What explains it; the clock's inverter has nothing to say. */
  readonly part: SupportPart | undefined;
}

export const LOGIC_CHIPS: readonly LogicChip[] = [
  ...BUFFERS.map((buffer) => ({ ...buffer, label: "74HC368", part: "buffers" as const })),
  { ...placed("cic"), pins: 8, label: "CIC 3193A", part: "cic" },
  { ...placed("inverter"), pins: 7, label: "74HCU04", part: undefined },
];

/** The 21.477272 MHz crystal. */
export const CRYSTAL: Box = placed("crystal");
/** The expansion port's edge connector, along the top: 48 pins, 24 a side. */
export const EXPANSION: Box = placed("expansion");
export const EXPANSION_CONTACTS = 24;
/**
 * The way into the Board Library: a shelf of cartridges beside the
 * connector, under the board's left edge, as far below the board as it
 * stands from the connector.
 */
export const LIBRARY_SHELF: Box = (() => {
  const width = 68;
  const gap = SLOT.x - (PCB.x + width);
  return { x: PCB.x, y: bottom(PCB) + gap, width, height: 96 };
})();
/** Where the cartridge's name is printed: along its foot, under its parts. */
export const CARTRIDGE_LABEL = {
  x: CARTRIDGE.x + CART_LAYOUT.inset,
  y: CARTRIDGE.y + CARTRIDGE.height - 7,
} as const;
/** The RF modulator's box, over the board's bottom right corner and past its edges. */
export const RF: Box = placed("modulator");
/** The drawing's top edge, over the controllers' zone, and its height, to just under the lowest of the modulator, its jacks and the cartridge. */
export const BOARD_TOP = ZONE_TOP - 12;
export const BOARD_HEIGHT =
  Math.max(bottom(RF), JACKS.rf.y + JACK_RADIUS, bottom(CARTRIDGE)) + 12 - BOARD_TOP;

/**
 * The drawing's frame, its top edge and height: over the controllers' zone
 * while they are shown, else from 0, which leaves the board the same margin
 * above as at its left.
 */
export function boardFrame(controllers: boolean): {
  readonly top: number;
  readonly height: number;
} {
  const top = controllers ? BOARD_TOP : 0;
  return { top, height: BOARD_HEIGHT - (top - BOARD_TOP) };
}
/** The modulator's board inside the box, seen through it. */
export const RF_BOARD: Box = placed("rfBoard");

/**
 * A jack's barrel, from inside the modulator's box out to its face: the
 * video and audio jacks stand out of its right side, the RF output out of
 * its foot, as the photograph has them.
 */
export function barrelOf(jack: { readonly x: number; readonly y: number }): Box {
  const across = JACK_RADIUS * 1.6;
  const into = 2;
  return jack.x > right(RF)
    ? {
        x: right(RF) - into,
        y: jack.y - across / 2,
        width: jack.x - right(RF) + into,
        height: across,
      }
    : {
        x: jack.x - across / 2,
        y: bottom(RF) - into,
        width: across,
        height: jack.y - bottom(RF) + into,
      };
}

/** The front panel's connector (power and reset), on the right edge. */
export const FRONT_PANEL: Box = placed("panel");
/** Diode arrays beside the controller ports. */
export const DIODE_ARRAYS: readonly Box[] = [1, 2, 3, 4].map((index) =>
  placed(`diode${String(index)}`),
);

/** The board's number, printed in a box near the right end of the cartridge connector. */
export const BOARD_NUMBER: Box = placed("boardNumber");

/**
 * The board's white printing that is not a label, traced from the
 * photograph: outlines, symbols and marks, drawn along its strokes'
 * centrelines as one path, all of the ink's width.
 */
export const SILK: string = TRACED.silk;
export const SILK_WIDTH = TRACED.silkWidth;

/**
 * The board's printed labels: designators, values and names, where the
 * photograph has them (the printing is the board's: a part nudged clear of
 * the drawing's own wires leaves its label where it was printed).
 */
export const LABELS: readonly DrawnLabel[] = TRACED.labels;

/**
 * The boxes round the tinned bands along the board's top and left edges and
 * in its top right corner, where the metal shield is soldered on: what the
 * small parts keep clear of. The metal itself is traced (`MAINBOARD.plating`).
 */
export const SHIELD_TOP: Box = placed("shieldTop");
export const SHIELD_LEFT: Box = placed("shieldLeft");
export const SHIELD_CORNER: Box = placed("shieldCorner");

/** The plated holes in the shield's bands, and their radius. */
export const SHIELD_HOLES: readonly { readonly x: number; readonly y: number }[] = TRACED.holes;
export const SHIELD_HOLE_RADIUS = 5;

/** The board's bare holes, unplated, in the tinned metal, where it is screwed down, with their radii. */
export const MOUNTING_HOLES: readonly {
  readonly x: number;
  readonly y: number;
  readonly r: number;
}[] = TRACED.screws;

/** The chips soldered to the mainboard; the cartridge's are its own. */
export const MAINBOARD_CHIPS = ["cpu", "ppu", "wram", "decoder", "latch", "vram"] as const;

/** How far a chip's footprint reaches past its package, across and along the pins. */
const FOOTPRINT_SIDE = 6;
const FOOTPRINT_END = 5;

/** The room a chip takes on the board: its package, its pins and their pads. */
export function footprintOf(part: Box): Box {
  return {
    x: part.x - FOOTPRINT_SIDE,
    y: part.y - FOOTPRINT_END,
    width: part.width + 2 * FOOTPRINT_SIDE,
    height: part.height + 2 * FOOTPRINT_END,
  };
}

/** A pin's width, and how far it stands out of its package. */
const PIN_WIDTH = 3;
const PIN_LENGTH = 4;

/** The pins of `part`, as one path: a row along each long side, and the short sides too on a square package. */
export function pinsPath(part: Package): string {
  const { x, y, width, height, pins } = part;
  const pin = (left: number, top: number, across: number, down: number) =>
    `M${String(left)} ${String(top)}h${String(across)}v${String(down)}h${String(-across)}z`;
  const spacing = width / pins;
  const rows = Array.from({ length: pins }, (_, index) => {
    const left = x + spacing * (index + 0.5) - PIN_WIDTH / 2;
    return (
      pin(left, y - PIN_LENGTH, PIN_WIDTH, PIN_LENGTH) +
      pin(left, y + height, PIN_WIDTH, PIN_LENGTH)
    );
  });
  if (part.square === true) {
    const count = Math.max(2, Math.floor(height / (width / pins)));
    const step = height / count;
    for (let index = 0; index < count; index++) {
      const top = y + step * (index + 0.5) - PIN_WIDTH / 2;
      rows.push(
        pin(x - PIN_LENGTH, top, PIN_LENGTH, PIN_WIDTH) +
          pin(x + width, top, PIN_LENGTH, PIN_WIDTH),
      );
    }
  }
  return rows.join("");
}

/** How far a package's ejector-pin dimples sit in from its bottom corners, and their radius. */
export const DIMPLE_INSET = { x: 12, y: 9 } as const;
export const DIMPLE_RADIUS = 3;

/** The notch that marks a package's pin 1 end, at its left. */
export function notchPath(part: Box): string {
  const middle = part.y + part.height / 2;
  return `M${String(part.x)} ${String(middle - 5)}a5 5 0 0 1 0 10z`;
}

/** A straight run of a path. */
export interface Segment {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}

/** The runs of a path made of moves and horizontal and vertical lines. */
export function segments(d: string): Segment[] {
  const runs: Segment[] = [];
  let x = 0;
  let y = 0;
  for (const [, command = "", args = ""] of d.matchAll(/([MHV])([^MHV]*)/g)) {
    const values = args
      .trim()
      .split(/[\s,]+/)
      .map(Number);
    const [first = 0, second = 0] = values;
    switch (command) {
      case "M":
        x = first;
        y = second;
        break;
      case "H":
        runs.push({ x1: x, y1: y, x2: first, y2: y });
        x = first;
        break;
      case "V":
        runs.push({ x1: x, y1: y, x2: x, y2: first });
        y = first;
        break;
    }
  }
  return runs;
}

/** The box covered by `segment` drawn `width` units wide. */
export function segmentBox(segment: Segment, width: number): Box {
  const half = width / 2;
  return {
    x: Math.min(segment.x1, segment.x2) - half,
    y: Math.min(segment.y1, segment.y2) - half,
    width: Math.abs(segment.x2 - segment.x1) + width,
    height: Math.abs(segment.y2 - segment.y1) + width,
  };
}

export function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/** The box a line of text covers, from its size in units and an advance per character. */
export function textBox(
  x: number,
  y: number,
  text: string,
  size: number,
  anchor: "start" | "middle" | "end",
): Box {
  const width = text.length * size * 0.66;
  const left = anchor === "start" ? x : anchor === "middle" ? x - width / 2 : x - width;
  return { x: left, y: y - size * 0.8, width, height: size };
}

/** A wire's label at its widest: /NMI on the interrupt line, a byte count on the rest. */
export function wireLabelBox(wire: Wire): Box {
  const { label } = WIRE_SHAPES[wire];
  return textBox(label.x, label.y, wire === "nmi" ? "/NMI" : "123,456", 11, label.anchor);
}

/*
 * What was traced from the photograph (`views/traced/nes-cpu-07.ts`): its
 * small parts, copper and pads, scaled onto the board as everything is.
 */

/**
 * How far the drawing moves a part from where the photograph has it, by key: only
 * where its bigger chips, its wires or another part would cover it. Written
 * by `board-nudges.test.ts` (run with BOARD_NUDGES set) whenever the layout
 * or the tracing changes; not by hand.
 */
const NUDGES: Readonly<Record<string, Point>> = {
  R9: [-12, 0],
  R7: [0, 1],
  R14: [0, 14],
  C38: [10, 0],
  "ceramic@3121,416": [-16, 0],
  "ceramic@3623,773": [0, 3],
  C15: [2, 0],
  C21: [0, -4],
  C20: [0, -1],
  C12: [-1, 0],
  C32: [-2, -6],
  "ceramic@2925,1252": [7, 0],
  C46: [0, -18],
  C23: [0, -20],
  C9: [0, 19],
  C2: [0, -15],
};

/** Each small part where the photograph has it, before any nudge, with its key. */
export const TRACED_PASSIVES: readonly { readonly key: string; readonly passive: Passive }[] =
  TRACED.passives;

/** The small parts as drawn: where the photograph has them, nudged. */
export const PASSIVES: readonly Passive[] = TRACED_PASSIVES.map(({ key, passive }) => {
  const [dx, dy] = NUDGES[key] ?? [0, 0];
  return {
    ...passive,
    x: passive.x + dx,
    y: passive.y + dy,
  };
});

/**
 * Everything on the board but its small parts: the chips, the connectors and
 * other parts drawn as boxes, the shield's metal, and the wires and their
 * counts. The small parts are placed clear of all of it.
 */
export function fixedBoxes(): Box[] {
  return [
    ...solidBoxes(),
    ...WIRES.flatMap((wire) => segments(WIRE_SHAPES[wire].d).map((run) => segmentBox(run, 3))),
    ...WIRES.map(wireLabelBox),
  ];
}

/** The parts drawn as boxes, which cover the board under them. */
function solidBoxes(): Box[] {
  return [
    ...MAINBOARD_CHIPS.map((chip) => footprintOf(CHIP_SHAPES[chip])),
    ...LOGIC_CHIPS.map(footprintOf),
    CRYSTAL,
    EXPANSION,
    SLOT,
    RF,
    FRONT_PANEL,
    STICKER,
    SHIELD_TOP,
    SHIELD_LEFT,
    SHIELD_CORNER,
    BOARD_NUMBER,
    ...PLUGS,
    ...DIODE_ARRAYS,
  ];
}

/**
 * Everything that covers a pad: the parts drawn as boxes and the small
 * parts. A wire and its count do not: they lie over pads as they do over
 * the copper, and the board shows round them.
 */
function covering(): Box[] {
  return [...solidBoxes(), ...PASSIVES.map(passiveBox)];
}

/** The board inside its edge, where copper may run. */
const INSIDE: Box = { x: PCB.x + 2, y: PCB.y + 2, width: PCB.width - 4, height: PCB.height - 4 };
const isInside = ([x, y]: Point) =>
  x >= INSIDE.x && x <= INSIDE.x + INSIDE.width && y >= INSIDE.y && y <= INSIDE.y + INSIDE.height;

/** The top copper's tracks, routed at 0°, 45° and 90° as the board's are, each as wide as the photograph's. */
export const COPPER: readonly DrawnTrack[] = TRACED.copper;

/** The top copper's broad pours, each its outline and then its holes, filled even-odd. */
export const POURS: readonly string[] = TRACED.pours;

/** A solder pad's radius, and the clearance it keeps from the parts drawn over the board. */
export const SOLDER_PAD_RADIUS = 2.6;
const PAD_CLEARANCE = 1;

function padBox([x, y]: Point): Box {
  const reach = SOLDER_PAD_RADIUS + PAD_CLEARANCE;
  return { x: x - reach, y: y - reach, width: 2 * reach, height: 2 * reach };
}

/**
 * The solder pads the photograph shows, vias and the pads beside parts:
 * one a part would cover is left out, as are those under
 * the chips, which are their pins. Pads in a row stand as near each other
 * as the photograph has them.
 */
export const SOLDER_PADS: readonly Point[] = (() => {
  const covered = covering();
  return TRACED.pads.filter((pad) => {
    const box = padBox(pad);
    return isInside(pad) && !covered.some((other) => overlaps(other, box));
  });
})();

/** A small part on the RF board's solder side: its centre, direction and colour. */
export interface RfPart {
  readonly at: Point;
  readonly vertical: boolean;
  readonly colour: SmdColour;
}

/*
 * The RF modulator's board as it shows through its box: its solder side,
 * traced by hand from the same photograph. Its copper is a few broad areas
 * parted by gaps, with solder pads, bigger fills of solder, and small parts
 * mounted on this side. The pads and parts are where the photograph has
 * them; the gaps are the main ones, simplified.
 */
export const RF_PADS: readonly Point[] = RF_TRACED.pads.map((point) => tenths(toBoard(point)));
export const RF_BLOBS: readonly TracedBlob[] = RF_TRACED.blobs.map((blob) => ({
  at: tenths(toBoard(blob.at)),
  width: tenth(blob.width * PHOTO_SCALE),
  height: tenth(blob.height * PHOTO_SCALE),
}));
export const RF_PARTS: readonly RfPart[] = RF_TRACED.parts.map((part) => ({
  at: tenths(toBoard(part.at)),
  vertical: part.vertical ?? false,
  colour: part.colour ?? "tan",
}));
export const RF_GAPS: readonly string[] = RF_TRACED.gaps.map((gap) =>
  pathOf(gap.map((point) => tenths(toBoard(point)))),
);
