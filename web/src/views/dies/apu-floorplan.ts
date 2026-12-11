/**
 * The APU's corner of the 2A03's die, as the APU view draws it: the top
 * left of a real RP2A03G, closer up than the CPU view shows it, with each
 * channel's own parts (envelope, timer, sweep, sequencer, shift register)
 * where Quietust's traced layout has them.
 *
 * The two pulse channels run across the top as mirror images, each with
 * its sweep unit (a barrel shifter and adders) on the inner side; the
 * frame counter stands at their right, past the `$4016` output latch and
 * the APU's clock generator. Triangle and noise fill the left below them,
 * the DMC's parts stand in a column at their right, and the four length
 * counters lie side by side along the bottom with the table they load
 * from. Every channel has a readback port for Ricoh's test mode at its
 * outer edge. The two DACs that mix the channels sit apart: the pulses'
 * near the top edge, triangle, noise and DMC's at the left, each wired to
 * its own audio pin. Past the right and bottom edges of the drawing the
 * die goes on, to the DMA units and the 6502.
 *
 * Positions are measured on Quietust's region map of the die (1200 units
 * across for the whole die) and stretched to leave room for words: each
 * channel's parts keep their arrangement, scaled into the room under its
 * name. Where the die interleaves two channels (the DMC's output counter
 * sits in the triangle's corner) the drawing keeps each to its own box.
 *
 * - https://www.qmtpro.com/~nes/chipimages/#rp2a03g
 * - https://github.com/emu-russia/breaks (Breaking NES: the APU)
 */

import type { ApuBlock } from "./apu";
import type { Box } from "./die";
import {
  partsUnderWords,
  placePads,
  rows,
  span,
  tangle,
  type DieRegion,
  type FloorPlan,
  type PartPlace,
} from "./floorplan";

/** The drawing's size, in its own units. */
export const APU_DIE_WIDTH = 1400;
export const APU_DIE_HEIGHT = 1040;

/** The die: its top and left edges are the drawing's; it runs on past the right and bottom. */
const DIE: Box = { x: 8, y: 8, width: APU_DIE_WIDTH + 40, height: APU_DIE_HEIGHT + 40 };

/** The units, in the order they are drawn and tabbed through. */
export const APU_BLOCKS: readonly ApuBlock[] = [
  "pulse2",
  "pulse1",
  "frame-counter",
  "triangle",
  "noise",
  "dmc",
  "length",
];

export const APU_BOXES: Readonly<Record<ApuBlock, Box>> = {
  pulse2: span(283, 120, 686, 400),
  pulse1: span(722, 120, 1125, 400),
  "frame-counter": span(1210, 120, 1390, 420),
  triangle: span(256, 455, 540, 655),
  noise: span(256, 667, 540, 852),
  dmc: span(556, 455, 770, 852),
  length: span(256, 866, 770, 1030),
};

/** A unit's parts, from its box on the region map and theirs, under its `lines` lines of words. */
function partsOf(
  block: ApuBlock,
  lines: number,
  source: Box,
  parts: readonly PartPlace[],
): DieRegion[] {
  return partsUnderWords(APU_BOXES[block], lines, source, parts);
}

/** The parts drawn inside each unit, from the region map. */
const PARTS: readonly DieRegion[] = [
  ...partsOf("pulse2", 3, span(172, 128, 424, 375), [
    ["envelope", span(172, 132, 244, 293)],
    ["timer", span(245, 133, 298, 340)],
    ["sweep adders", span(300, 128, 401, 298)],
    ["$4005", span(354, 299, 424, 375)],
    ["output", span(172, 297, 205, 369)],
    ["duty", span(208, 297, 244, 369)],
  ]),
  ...partsOf("pulse1", 3, span(446, 128, 698, 375), [
    ["sweep adders", span(467, 128, 570, 298)],
    ["$4001", span(446, 299, 516, 375)],
    ["timer", span(571, 133, 625, 340)],
    ["envelope", span(625, 132, 698, 293)],
    ["duty", span(625, 297, 661, 369)],
    ["output", span(665, 297, 698, 369)],
  ]),
  ...partsOf("frame-counter", 2, span(760, 135, 840, 420), [
    ["LFSR", span(760, 135, 840, 345)],
    ["$4017", span(776, 345, 840, 420)],
  ]),
  ...partsOf("triangle", 3, span(155, 478, 355, 672), [
    ["linear counter", span(210, 478, 282, 628)],
    ["timer", span(283, 510, 355, 672)],
    ["output", span(155, 597, 209, 668)],
  ]),
  ...partsOf("noise", 3, span(155, 681, 409, 866), [
    ["envelope", span(155, 681, 227, 739)],
    ["counter", span(174, 797, 228, 857)],
    ["LFSR", span(228, 690, 282, 857)],
    ["timer", span(283, 710, 330, 857), "vertical"],
    ["lookup", span(332, 795, 405, 866)],
    ["out", span(155, 773, 173, 857), "vertical"],
  ]),
  ...partsOf("dmc", 3, span(336, 503, 483, 926), [
    ["length", span(355, 510, 409, 687)],
    ["buffer", span(428, 503, 483, 627)],
    ["bits", span(336, 749, 391, 790)],
    ["timer", span(428, 735, 464, 850)],
    ["lookup", span(384, 860, 451, 926)],
  ]),
  ...partsOf("length", 3, span(155, 882, 460, 1036), [
    ["noise", span(155, 882, 209, 1030)],
    ["triangle", span(209, 882, 264, 1030)],
    ["pulse 2", span(264, 882, 319, 1030)],
    ["pulse 1", span(319, 882, 372, 1030)],
    ["lookup", span(389, 928, 460, 1036)],
  ]),
];

/** The 6502's corner, past the DMA column: drawn as a region the CPU view explains. */
const CORE: Box = span(984, 600, 1392, 1032);

/** The die's other circuits, drawn as regions. */
const REGIONS: readonly DieRegion[] = [
  { ...span(900, 70, 1010, 92), label: "pulse DAC" },
  { ...span(80, 555, 130, 654), label: "DAC → SND2", vertical: true },
  { ...span(179, 288, 260, 350), label: "readback" },
  { ...span(1140, 326, 1196, 400), label: "readback", vertical: true },
  { ...span(150, 465, 240, 550), label: "readback" },
  { ...span(150, 580, 240, 640), label: "readback" },
  { ...span(150, 770, 240, 835), label: "readback" },
  { ...span(1140, 128, 1196, 190), label: "$4016" },
  { ...span(1140, 206, 1196, 314), label: "APU clock", vertical: true },
  { ...span(786, 455, 900, 700), label: "sprite DMA" },
  { ...span(786, 712, 900, 1030), label: "DMC address" },
  { ...span(920, 440, 1092, 520), label: "$4000–$401F enables" },
  { ...CORE, label: "6502 core" },
];

/**
 * The 2A03's pads along the top and left edges, at the same fractions of
 * the whole die's sides as the CPU view's, on the whole die as this
 * drawing would show it: the region map's 1200 units, 1.6 to a unit across
 * and 0.95 down.
 */
const PADS = placePads({ x: DIE.x, y: DIE.y, width: 1920, height: 1140 }, 30, [
  ["top", "A1", 0.115],
  ["top", "A0", 0.186],
  ["top", "/RST", 0.258],
  ["top", "SND2", 0.334],
  ["top", "SND1", 0.399],
  ["top", "VCC", 0.575],
  ["top", "OUT0", 0.675],
  ["left", "A2", 0.044],
  ["left", "A3", 0.116],
  ["left", "A4", 0.189],
  ["left", "A5", 0.261],
  ["left", "A6", 0.334],
  ["left", "A7", 0.644],
  ["left", "A8", 0.717],
  ["left", "A9", 0.789],
  ["left", "A10", 0.862],
]);

/** The APU's corner of the 2A03's die, around and under its units. */
export const APU_PLAN: FloorPlan = {
  width: APU_DIE_WIDTH,
  height: APU_DIE_HEIGHT,
  dies: [DIE],
  padSize: 30,
  pads: PADS,
  regions: REGIONS,
  outlines: [],
  parts: PARTS,
  marks: [],
  buses: [
    // Each DAC to its audio pin, entering the pad from the side, clear of its name.
    "M900 81H800V29H789",
    "M105 555V100H625V29H634",
    // The `$4000`–`$401F` decoder's bus, down the 6502's side.
    "M952 520V1040",
  ],
  textures: [
    { kind: "tangle", path: tangle(CORE, 70, 2403) },
    { kind: "rows", path: rows(span(786, 476, 900, 700), 8) },
    { kind: "rows", path: rows(span(786, 733, 900, 1030), 15) },
  ],
};
