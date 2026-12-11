/**
 * The mainboard's two glue chips as the glue view draws them: the
 * 74LS139's die and the 74LS373's, side by side, each with its pads in the
 * package's pin order round it, as a die is bonded (pin 1 at the top
 * left, down the left side, along the bottom, up the right and back along
 * the top).
 *
 * The '139 is two identical 2-to-4 decoders, each beside its own pins:
 * the first by pins 1–7 at the left and bottom, the second by pins 9–15
 * at the right and top. The '373 is eight D latches, each beside its bit's
 * D and Q pins round the edge, with the latch enable's and output
 * enable's buffers in the middle. No one has published traced dies of
 * these parts, so this is how such chips are organised, not one die's
 * layout.
 *
 * - https://www.nesdev.org/wiki/74139
 * - https://www.nesdev.org/wiki/PPU_rendering
 */

import type { Box } from "./die";
import { padRow, placePads, span, type DieRegion, type FloorPlan } from "./floorplan";
import type { GlueBlock } from "./glue";

export const GLUE_DIE_WIDTH = 1200;
export const GLUE_DIE_HEIGHT = 600;

const DECODER_DIE = span(8, 8, 588, 592);
const LATCH_DIE = span(612, 8, 1192, 592);

export const GLUE_BOXES: Readonly<Record<GlueBlock, Box>> = {
  decoder: span(90, 80, 506, 520),
  latch: span(694, 80, 1110, 520),
};

const PARTS: readonly DieRegion[] = [
  { ...span(100, 300, 296, 506), label: "decoder 1" },
  { ...span(300, 150, 496, 290), label: "decoder 2" },
  { ...span(704, 200, 784, 290), label: "bit 0" },
  { ...span(704, 330, 784, 420), label: "bit 1" },
  { ...span(800, 440, 900, 506), label: "bit 2" },
  { ...span(920, 440, 1010, 506), label: "bit 3" },
  { ...span(1020, 320, 1100, 410), label: "bit 4" },
  { ...span(1020, 230, 1100, 310), label: "bit 5" },
  { ...span(990, 150, 1090, 220), label: "bit 6" },
  { ...span(800, 150, 900, 220), label: "bit 7" },
  { ...span(820, 260, 990, 400), label: "LE · /OE" },
];

const PADS = [
  ...placePads(DECODER_DIE, 30, [
    ...padRow("left", ["/1G", "1A", "1B", "/1Y0"], 0.2, 0.8),
    ...padRow("bottom", ["/1Y1", "/1Y2", "/1Y3", "GND"], 0.2, 0.8),
    ...padRow("right", ["/2Y3", "/2Y2", "/2Y1", "/2Y0"], 0.8, 0.2),
    ...padRow("top", ["2B", "2A", "/2G", "VCC"], 0.8, 0.2),
  ]),
  ...placePads(LATCH_DIE, 30, [
    ...padRow("left", ["/OE", "Q0", "D0", "D1", "Q1"], 0.15, 0.85),
    ...padRow("bottom", ["Q2", "D2", "D3", "Q3", "GND"], 0.15, 0.85),
    ...padRow("right", ["LE", "Q4", "D4", "D5", "Q5"], 0.85, 0.15),
    ...padRow("top", ["Q6", "D6", "D7", "Q7", "VCC"], 0.85, 0.15),
  ]),
];

/** The two glue chips' dies, around and under their units. */
export const GLUE_PLAN: FloorPlan = {
  width: GLUE_DIE_WIDTH,
  height: GLUE_DIE_HEIGHT,
  dies: [DECODER_DIE, LATCH_DIE],
  padSize: 30,
  pads: PADS,
  regions: [],
  outlines: [],
  parts: PARTS,
  marks: [],
  buses: [],
  textures: [],
};
