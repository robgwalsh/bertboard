/**
 * The 2A03 as the CPU view draws it: its package cut open on a real
 * RP2A03G's die, every unit where the die has it.
 *
 * The die is turned a quarter turn anticlockwise from the way its pictures
 * are published, which is how it lies in the package on the mainboard: the
 * notch and pin 1 at the left. So the pulse channels run down its left side
 * (pulse 1 above pulse 2), the other channels fill the bottom, the DMA units
 * and the length counters lie to the right of them, and the 6502 core, the
 * whole of the original chip at a little over half its size, sits at the top
 * right with its decoder down its left side and its registers in rows, a
 * column to a bit.
 *
 * `parts/rp2a03g.ts` says where the places are from. The metal is traced
 * from Breaking NES's masks by `scripts/trace-die.sh rp2a03g`.
 */

import { CHIP_PINS } from "../netlist/nes-cpu-07";
import { CHIP_SHAPES } from "../motherboard";
import type { ApuBlock } from "./apu";
import {
  pinsFrom,
  placeParts,
  planSoleChip,
  soleChip,
  tidyPlaces,
  toneAmong,
  type ChipPlan,
  type Work,
} from "./chip-plan";
import { placeUnits, type Box, type Tone, type UnitPlaces } from "./die";
import { RP2A03G_PARTS, core } from "./parts/rp2a03g";
import { span } from "./silicon";

/** The 6502's units, as its die lays them out. */
export type CoreBlock =
  "interrupts" | "decode" | "flags" | "address" | "index" | "alu" | "accumulator" | "pc" | "data";

/** Every unit the CPU view draws: the 6502's, the APU's, which is on the same die, and Ricoh's others. */
export type CpuBlock = CoreBlock | ApuBlock | "sprite-dma" | "sample-dma" | "ports";

/** The bond pads' middles in the mask, by pin (`scripts/dies/rp2a03g.json`). */
export const CPU_PADS: readonly (readonly [number, number])[] = [
  [2585, 270],
  [2167, 272],
  [1664, 272],
  [1202, 272],
  [741, 272],
  [273, 360],
  [274, 821],
  [274, 1283],
  [273, 1745],
  [273, 2207],
  [274, 4178],
  [273, 4639],
  [274, 5101],
  [274, 5563],
  [274, 6024],
  [741, 6113],
  [1203, 6112],
  [1664, 6113],
  [2126, 6112],
  [2900, 6050],
  [3760, 6114],
  [4371, 6113],
  [4833, 6114],
  [5295, 6113],
  [5756, 6113],
  [6225, 6025],
  [6225, 5563],
  [6225, 5102],
  [6225, 4640],
  [6224, 4182],
  [6224, 2399],
  [6226, 1744],
  [6226, 1282],
  [6224, 822],
  [6226, 359],
  [5755, 270],
  [5293, 271],
  [4831, 272],
  [4369, 271],
  [3720, 330],
];

const CHIP = soleChip({
  ref: "U6",
  pinNames: CHIP_PINS.U6,
  marking: "RP2A03G",
  tone: "cpu",
  shape: CHIP_SHAPES.cpu,
  picture: { width: 6500, height: 6391 },
  turn: 270,
  pads: CPU_PADS,
  padSize: 196,
  metal: async () => (await import("../traced/dies/rp2a03g")).METAL,
  about: {
    name: "The CPU's die",
    part: "Ricoh RP2A03G",
    paragraphs: [
      "The chip itself: a small square of silicon, in a long package that is there to hold it and its pins. It is drawn larger than life, and the way the pins' legs run in to it is how such packages are made, not this one measured.",
      "The lines are its metal, the top layer of wiring, traced from a real one. Each unit's is in the colour of its work, and what carries power and ground is dimmer. The transistors are underneath.",
    ],
    facts: [
      { label: "Made by", value: "Ricoh" },
      { label: "Holds", value: "a 6502, the APU and two DMA units" },
    ],
  },
  serves: {
    1: ["dac-pulse"],
    2: ["dac-others"],
    3: ["core-inputs"],
    ...pinsFrom(4, 19, ["address-switch"]),
    ...pinsFrom(21, 28, ["core-dl", "dma-buffer", "dmc-buffer"]),
    29: ["clock-divider"],
    30: [
      "pulse1-readback",
      "pulse2-readback",
      "triangle-readback",
      "noise-readback",
      "dmc-readback",
    ],
    31: ["m2-driver"],
    32: ["core-inputs"],
    33: ["core-inputs"],
    34: ["dma-buffer"],
    35: ["register-select"],
    36: ["register-select"],
    ...pinsFrom(37, 39, ["out-latch"]),
  },
});

/** Where each unit is in the mask. A unit in several pieces has its name in the first. */
const PLACES: UnitPlaces<CpuBlock> = {
  pulse2: [span(875, 730, 2310, 2045)],
  pulse1: [span(2390, 730, 3835, 2045)],
  ports: [span(3925, 745, 4115, 1015)],
  "frame-counter": [span(4190, 740, 4505, 2310)],
  triangle: [
    span(1528, 2755, 1905, 3735),
    span(1135, 2585, 1528, 3215),
    span(1235, 3215, 1528, 3425),
    span(825, 3225, 1235, 3635),
  ],
  noise: [
    span(835, 3695, 1240, 4655),
    span(1240, 3715, 1510, 4655),
    span(1510, 3845, 1737, 4715),
    span(1737, 4315, 2065, 4725),
    span(2065, 4325, 2205, 4675),
  ],
  dmc: [
    span(1925, 2715, 2600, 3405),
    span(1925, 3405, 2205, 3745),
    span(2205, 3405, 2600, 3915),
    span(1737, 3755, 2205, 4015),
    span(1805, 4045, 2105, 4315),
    span(2285, 3975, 2496, 4615),
    span(835, 2595, 1125, 3205),
    span(2070, 4720, 2435, 5030),
  ],
  length: [span(835, 4785, 1995, 5610), span(2090, 5032, 2495, 5610)],
  "sprite-dma": [span(2602, 2755, 2893, 4135)],
  "sample-dma": [span(2498, 4295, 2890, 5505)],
  interrupts: [core(110, 875, 398, 1700), core(675, 1835, 1035, 2465)],
  decode: [
    core(398, 470, 4085, 1195),
    core(115, 395, 398, 875),
    core(4145, 505, 4465, 1185),
    core(4105, 1265, 4545, 2075),
  ],
  flags: [core(3245, 1765, 4095, 2490), core(3245, 2490, 3745, 2895)],
  address: [core(585, 2900, 882, 4505), core(615, 4540, 3735, 4745)],
  index: [core(882, 2900, 1232, 4505)],
  alu: [core(1232, 2900, 2367, 4505)],
  accumulator: [core(2367, 2900, 2597, 4505)],
  pc: [core(2597, 2900, 3285, 4505)],
  data: [core(3415, 2905, 3905, 4535)],
};

/** The 6502 core's corner of the die. */
export const CORE: Box = CHIP.placed.boxOf(span(3300, 3040, 5700, 5650));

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
export const APU_BLOCKS: readonly ApuBlock[] = [
  "pulse1",
  "pulse2",
  "frame-counter",
  "triangle",
  "noise",
  "dmc",
  "length",
];

/** Every unit, in the order they are drawn and tabbed through. */
export const CPU_BLOCKS: readonly CpuBlock[] = [
  ...APU_BLOCKS.slice(0, 2),
  "ports",
  ...APU_BLOCKS.slice(2),
  "sprite-dma",
  "sample-dma",
  ...CORE_BLOCKS,
];

/** What the units do, which colours them. */
const WORKS: readonly Work<CpuBlock>[] = [
  {
    dye: "rose",
    name: "Decoding, flags and interrupts",
    units: { plain: ["decode"], deep: ["flags"], pale: ["interrupts"] },
  },
  {
    dye: "gold",
    name: "Registers and arithmetic",
    // The address latch runs up the side of all the others.
    units: {
      plain: ["data", "accumulator", "index"],
      deep: ["pc", "alu"],
      pale: ["address"],
    },
  },
  {
    dye: "iris",
    name: "Sound channels",
    units: { plain: ["pulse1", "dmc"], deep: ["pulse2", "noise"], pale: ["triangle"] },
  },
  {
    dye: "teal",
    name: "Sound timing",
    units: { plain: ["length"], deep: ["frame-counter"] },
  },
  {
    dye: "leaf",
    name: "DMA and controllers",
    units: { plain: ["sprite-dma", "ports"], deep: ["sample-dma"] },
  },
];

/** A unit's colour, and its parts'. */
export function cpuTone(unit: CpuBlock | undefined): Tone {
  return toneAmong(WORKS, unit);
}

const TIDY = tidyPlaces(
  placeUnits(PLACES, CHIP.placed.boxOf),
  placeParts(RP2A03G_PARTS, CHIP.placed, cpuTone),
);

/** Every unit in its place. */
export const CPU_UNITS = TIDY.units;

/** The 2A03 opened. */
export const CPU_PLAN: ChipPlan = planSoleChip(CHIP, TIDY, WORKS);
