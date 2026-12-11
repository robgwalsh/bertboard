/**
 * The 2A03's die as the CPU view draws it: the floor plan of a real
 * RP2A03G, with its 40 bond pads around the edge, the APU's units and
 * Ricoh's DMA and I/O logic where Quietust's traced layout has them, and
 * the 6502 core in the bottom right, its units where Visual 6502's layout
 * has them.
 *
 * On the 2A03G the pulse channels run across the top (pulse 2, then
 * pulse 1), with the `$4016` output latch, the APU's clock generator and
 * the frame counter to their right. Triangle, noise, DMC and the four
 * length counters fill the bottom left, sprite DMA and the DMC's address
 * counter (which drives the address bus during sample DMA) stand in a
 * column beside them, and the 6502 sits in the bottom right, beside its
 * own pads. Inside the 6502 the decode PLA runs across the top, random
 * logic fills the middle with the status flags at its right, and the
 * datapath fills the bottom, a row a bit and a column a register: the
 * address bus's low half, Y, X, S, the ALU, A, the program counter's high
 * then low half, and the data latches by the data pins.
 *
 * The units are where the die has them; their sizes and the gaps between
 * them are stretched to leave room for words, as on the mainboard, and
 * the PLA, datapath and random logic are drawn with textures that only
 * suggest what they look like under a microscope.
 *
 * - https://www.qmtpro.com/~nes/chipimages/ (the RP2A03G's traced layers)
 * - http://www.visual6502.org/ (the 6502's layout)
 * - https://www.righto.com/2013/01/a-small-part-of-6502-chip-explained.html
 */

import type { ApuBlock } from "./apu";
import type { Box } from "./die";
import {
  placePads,
  rows,
  tangle,
  type DieRegion,
  type FloorPlan,
  type Mark,
  type PadPlace,
} from "./floorplan";

/** The 6502's units, as its die lays them out. */
export type CoreBlock =
  "interrupts" | "decode" | "flags" | "address" | "index" | "alu" | "accumulator" | "pc" | "data";

/** Every unit the CPU view draws: the APU's are the APU view's. */
export type CpuBlock = CoreBlock | ApuBlock | "sprite-dma" | "sample-dma" | "ports";

/** The drawing's size, in its own units. */
export const CPU_DIE_WIDTH = 1320;
export const CPU_DIE_HEIGHT = 920;

/** The die itself. */
export const DIE: Box = { x: 8, y: 8, width: 1304, height: 904 };

/** The 6502 core's corner of the die. */
export const CORE: Box = { x: 592, y: 416, width: 598, height: 430 };

/** The datapath's row: a row of the drawing per bit, eight of them. */
export const DATAPATH: Box = { x: 602, y: 688, width: 578, height: 124 };

export const BLOCK_BOXES: Readonly<Record<CpuBlock, Box>> = {
  pulse2: { x: 84, y: 90, width: 262, height: 232 },
  pulse1: { x: 358, y: 90, width: 262, height: 232 },
  ports: { x: 632, y: 90, width: 180, height: 62 },
  "frame-counter": { x: 632, y: 162, width: 180, height: 160 },
  triangle: { x: 110, y: 336, width: 200, height: 156 },
  noise: { x: 110, y: 502, width: 200, height: 156 },
  dmc: { x: 320, y: 336, width: 112, height: 322 },
  length: { x: 110, y: 668, width: 322, height: 176 },
  "sprite-dma": { x: 442, y: 336, width: 128, height: 238 },
  "sample-dma": { x: 442, y: 584, width: 128, height: 260 },
  interrupts: { x: 602, y: 434, width: 220, height: 56 },
  decode: { x: 602, y: 498, width: 578, height: 84 },
  flags: { x: 924, y: 590, width: 256, height: 90 },
  address: { x: 602, y: DATAPATH.y, width: 96, height: DATAPATH.height },
  index: { x: 704, y: DATAPATH.y, width: 78, height: DATAPATH.height },
  alu: { x: 788, y: DATAPATH.y, width: 100, height: DATAPATH.height },
  accumulator: { x: 894, y: DATAPATH.y, width: 56, height: DATAPATH.height },
  pc: { x: 956, y: DATAPATH.y, width: 100, height: DATAPATH.height },
  data: { x: 1062, y: DATAPATH.y, width: 118, height: DATAPATH.height },
};

/** The units of the 6502 core, which sit inside `CORE`, as a reader goes through them. */
export const CORE_BLOCKS: readonly CoreBlock[] = [
  "interrupts",
  "decode",
  "flags",
  "address",
  "index",
  "alu",
  "accumulator",
  "pc",
  "data",
];

/** The APU's units, as a reader goes through them. */
export const APU_UNITS: readonly ApuBlock[] = [
  "pulse2",
  "pulse1",
  "frame-counter",
  "triangle",
  "noise",
  "dmc",
  "length",
];

/** Every unit, in the order they are drawn and tabbed through: the APU's corner, the DMA column, then the 6502. */
export const CPU_BLOCKS: readonly CpuBlock[] = [
  ...APU_UNITS.slice(0, 2),
  "ports",
  ...APU_UNITS.slice(2),
  "sprite-dma",
  "sample-dma",
  ...CORE_BLOCKS,
];

const APU_UNIT_SET: ReadonlySet<CpuBlock> = new Set(APU_UNITS);

/** Whether `block` is one of the APU's units, which open the APU's view. */
export function isApuUnit(block: CpuBlock): block is ApuBlock {
  return APU_UNIT_SET.has(block);
}

/** A bond pad's side length. */
const PAD_SIZE = 30;

/**
 * Where the pads are on the traced die, as fractions of its width or
 * height along their edge, clockwise from the top left. The 2A03G's die
 * labels the audio outputs SND1 and SND2, and the test pin DEBUG.
 */
const PAD_PLACES: readonly PadPlace[] = [
  ["top", "A1", 0.115],
  ["top", "A0", 0.186],
  ["top", "/RST", 0.258],
  ["top", "SND2", 0.334],
  ["top", "SND1", 0.399],
  ["top", "VCC", 0.575],
  ["top", "OUT0", 0.675],
  ["top", "OUT1", 0.746],
  ["top", "OUT2", 0.818],
  ["top", "/JOY1", 0.888],
  ["right", "/JOY2", 0.044],
  ["right", "R/W", 0.117],
  ["right", "/NMI", 0.189],
  ["right", "/IRQ", 0.261],
  ["right", "M2", 0.365],
  ["right", "DEBUG", 0.662],
  ["right", "CLK", 0.721],
  ["right", "D0", 0.789],
  ["right", "D1", 0.862],
  ["right", "D2", 0.934],
  ["bottom", "D3", 0.888],
  ["bottom", "D4", 0.818],
  ["bottom", "D5", 0.746],
  ["bottom", "D6", 0.675],
  ["bottom", "D7", 0.581],
  ["bottom", "GND", 0.438],
  ["bottom", "A15", 0.328],
  ["bottom", "A14", 0.257],
  ["bottom", "A13", 0.186],
  ["bottom", "A12", 0.115],
  ["left", "A11", 0.934],
  ["left", "A10", 0.862],
  ["left", "A9", 0.789],
  ["left", "A8", 0.717],
  ["left", "A7", 0.644],
  ["left", "A6", 0.334],
  ["left", "A5", 0.261],
  ["left", "A4", 0.189],
  ["left", "A3", 0.116],
  ["left", "A2", 0.044],
];

/** The 6502's random control logic, between its PLA and its datapath. */
export const RANDOM_LOGIC: Box = { x: 602, y: 590, width: 314, height: 90 };

/** The die's other circuits, drawn as regions. */
const REGIONS: readonly DieRegion[] = [
  { x: 382, y: 66, width: 96, height: 18, label: "pulse DAC" },
  { x: 78, y: 450, width: 26, height: 80, label: "DAC", vertical: true },
  { x: 574, y: 336, width: 140, height: 68, label: "$4000–$401F enables" },
  { x: 940, y: 350, width: 140, height: 30, label: "sprite DMA buffer" },
  { x: 1200, y: 426, width: 34, height: 104, label: "÷12 clock", vertical: true },
  { x: 832, y: 440, width: 168, height: 44, label: "clock Φ1 Φ2" },
  { ...RANDOM_LOGIC, label: "random control logic" },
  { x: 602, y: 818, width: 454, height: 20, label: "address high · A8–A15" },
];

/**
 * The pulse channels' sweep units, the barrel shifter and adders that
 * bend their pitch: the wide block in each, on the inner side, as the two
 * channels are laid out as mirror images.
 */
const SWEEPS: readonly DieRegion[] = [
  { x: 214, y: 196, width: 120, height: 118, label: "sweep" },
  { x: 370, y: 196, width: 120, height: 118, label: "sweep" },
];

/**
 * The 6502's own signals, where each joins the rest of the die along the
 * top of its corner, as fractions of the 6502's width.
 */
const CORE_SIGNAL_PLACES: readonly (readonly [string, number])[] = [
  ["NMI", 0.02],
  ["IRQ", 0.155],
  ["Φ1", 0.216],
  ["RDY", 0.269],
  ["RES", 0.376],
  ["Φ2", 0.471],
  ["SO", 0.576],
  ["Φ0", 0.709],
  ["R/W", 0.91],
];

const CORE_SIGNALS: readonly Mark[] = CORE_SIGNAL_PLACES.map(([label, along]) => ({
  label,
  x: CORE.x + 10 + along * (CORE.width - 40),
  y: CORE.y + 13,
}));

/** The 2A03's die, around and under its units. */
export const CPU_PLAN: FloorPlan = {
  width: CPU_DIE_WIDTH,
  height: CPU_DIE_HEIGHT,
  dies: [DIE],
  padSize: PAD_SIZE,
  pads: placePads(DIE, PAD_SIZE, PAD_PLACES),
  regions: REGIONS,
  outlines: [{ ...CORE, label: "6502" }],
  parts: SWEEPS,
  marks: CORE_SIGNALS,
  // The bus from the `$4000`–`$401F` decoder down the 6502's left side.
  buses: ["M581 404V846"],
  textures: [
    // The decode PLA's rows, the datapath's eight bit rows, and the random logic's wiring.
    { kind: "rows", path: rows(BLOCK_BOXES.decode, 13) },
    { kind: "rows", path: rows(DATAPATH, 8) },
    { kind: "tangle", path: tangle(RANDOM_LOGIC, 60, 6502) },
  ],
};
