/**
 * The 2C02 as the PPU view draws it: its package cut open on a real
 * RP2C02G's die, every unit where the die has it.
 *
 * The die lies in its package upside down from the way its pictures are
 * published. So sprite memory is the big array at the bottom left, its
 * two halves either side of its column decoder; the search for sprites and
 * the control registers are in the middle; and the beam's counters, their
 * decoder and the video generator are at the bottom right. The top half is
 * what draws: the background's fetching and scrolling at the left, by the
 * PPU's own address and data pins, and the eight sprite units side by side
 * at the right, with the palette under them.
 *
 * `parts/rp2c02g.ts` says where the places are from. The metal is traced
 * from Breaking NES's masks by `scripts/trace-die.sh rp2c02g`.
 */

import { CHIP_SHAPES } from "../motherboard";
import { CHIP_PINS } from "../netlist/nes-cpu-07";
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
import { placeUnits, type Tone, type UnitPlaces } from "./die";
import { RP2C02G_PARTS } from "./parts/rp2c02g";
import type { PpuBlock } from "./ppu";
import { span } from "./silicon";

/** The bond pads' middles in the mask, by pin (`scripts/dies/rp2c02g.json`). */
export const PPU_PADS: readonly (readonly [number, number])[] = [
  [6164, 2810],
  [6165, 2330],
  [6165, 1847],
  [6165, 1364],
  [6165, 881],
  [5944, 407],
  [5464, 407],
  [4978, 407],
  [4495, 407],
  [3359, 411],
  [2542, 408],
  [2091, 409],
  [1687, 410],
  [1003, 409],
  [520, 409],
  [327, 879],
  [327, 1362],
  [326, 1844],
  [327, 2384],
  [300, 2870],
  [328, 3544],
  [326, 4033],
  [327, 4437],
  [327, 4841],
  [326, 5246],
  [458, 5696],
  [930, 5696],
  [1402, 5696],
  [1874, 5696],
  [2346, 5696],
  [4028, 5696],
  [4511, 5696],
  [4995, 5696],
  [5478, 5696],
  [5961, 5696],
  [6166, 5246],
  [6166, 4763],
  [6166, 4279],
  [6167, 3796],
  [6160, 3327],
];

const CHIP = soleChip({
  ref: "U5",
  pinNames: CHIP_PINS.U5,
  marking: "RP2C02G",
  tone: "ppu",
  shape: CHIP_SHAPES.ppu,
  picture: { width: 6500, height: 6086 },
  turn: 180,
  pads: PPU_PADS,
  padSize: 190,
  metal: async () => (await import("../traced/dies/rp2c02g")).METAL,
  about: {
    name: "The PPU's die",
    part: "Ricoh RP2C02G",
    paragraphs: [
      "The chip itself: a small square of silicon, in a long package that is there to hold it and its pins. It is drawn larger than life, and the way the pins' legs run in to it is how such packages are made, not this one measured.",
      "The lines are its metal, the top layer of wiring, traced from a real one. Each unit's is in the colour of its work, and what carries power and ground is dimmer. The transistors are underneath.",
    ],
    facts: [
      { label: "Made by", value: "Ricoh" },
      { label: "Makes", value: "the whole picture, as a video signal" },
    ],
  },
  serves: {
    1: ["rw-decoder", "register-select"],
    ...pinsFrom(2, 9, ["mask", "ctrl", "oam-buffer", "scroll-registers", "read-buffer"]),
    ...pinsFrom(10, 12, ["register-select"]),
    13: ["rw-decoder", "register-select"],
    ...pinsFrom(14, 17, ["mux"]),
    18: ["pixel-clock", "phase"],
    19: ["hv-logic"],
    21: ["dac"],
    23: ["vram-control"],
    24: ["vram-control"],
    ...pinsFrom(25, 30, ["address-mux"]),
    ...pinsFrom(31, 38, ["address-mux", "read-buffer", "bg-shift", "h-flip"]),
    39: ["vram-control"],
  },
});

/** Where each unit is in the mask. A unit in several pieces has its name in the first. */
const PLACES: UnitPlaces<PpuBlock> = {
  video: [span(700, 870, 1250, 1585), span(700, 1585, 955, 2445), span(700, 2445, 1125, 2688)],
  port: [
    span(2615, 2440, 3565, 2740),
    span(1865, 875, 2235, 1400),
    span(2875, 695, 3185, 855),
    span(3028, 4475, 3405, 5255),
  ],
  evaluation: [
    span(2615, 875, 3565, 1485),
    span(3035, 1485, 3565, 1765),
    span(2615, 1785, 3565, 2240),
    span(2615, 2240, 3495, 2440),
  ],
  oam: [
    span(4180, 1005, 5665, 3495),
    span(5665, 2165, 5785, 2405),
    span(3885, 1145, 4180, 3365),
    span(3875, 785, 4180, 1145),
  ],
  palette: [
    span(795, 3085, 2030, 3455),
    span(795, 2692, 2025, 2995),
    span(2025, 2692, 2225, 2855),
    span(2030, 2925, 2205, 3495),
  ],
  mux: [span(2615, 2742, 3235, 3405)],
  sprites: [span(765, 3505, 3025, 5245), span(3030, 3785, 3295, 4315)],
  scroll: [span(4185, 4235, 5515, 4525), span(3935, 4595, 5505, 4805)],
  background: [
    span(3885, 4825, 5575, 5295),
    span(4295, 3565, 5195, 3938),
    span(5195, 3565, 5515, 3938),
  ],
};

/** The units, in the order they are drawn and tabbed through: the CPU's way in, then as a pixel is made. */
export const PPU_BLOCKS: readonly PpuBlock[] = [
  "port",
  "scroll",
  "background",
  "oam",
  "evaluation",
  "sprites",
  "mux",
  "palette",
  "video",
];

/** What the units do, which colours them. */
const WORKS: readonly Work<PpuBlock>[] = [
  { dye: "leaf", name: "Registers", units: { plain: ["port"] } },
  {
    dye: "teal",
    name: "Background and scrolling",
    units: { plain: ["background"], deep: ["scroll"] },
  },
  {
    dye: "iris",
    name: "Sprites",
    units: { plain: ["oam"], deep: ["evaluation"], pale: ["sprites"] },
  },
  { dye: "gold", name: "Palette and priority", units: { plain: ["mux"], deep: ["palette"] } },
  { dye: "rose", name: "Video signal", units: { plain: ["video"] } },
];

/** A unit's colour, and its parts'. */
export function ppuTone(unit: PpuBlock | undefined): Tone {
  return toneAmong(WORKS, unit);
}

const TIDY = tidyPlaces(
  placeUnits(PLACES, CHIP.placed.boxOf),
  placeParts(RP2C02G_PARTS, CHIP.placed, ppuTone),
);

/** Every unit in its place. */
export const PPU_UNITS = TIDY.units;

/** The 2C02 opened. */
export const PPU_PLAN: ChipPlan = planSoleChip(CHIP, TIDY, WORKS);
