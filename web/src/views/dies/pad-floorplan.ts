/**
 * A standard controller's 4021 as the controller view draws it: the die of
 * an 8-stage shift register, with its 16 pads in the package's pin order
 * round it, as a die is bonded, and its eight stages in shift order.
 *
 * Stage 8 drives Q8 (pin 3, on the left), the bit the console reads, so
 * the stages run from 8 at the left to 1 at the right, where the serial
 * input comes in (pin 11). Each stage's parallel input is the pin its
 * button is wired to: A to PI-8, B to PI-7, Select to PI-6, Start to
 * PI-5 along the top, Up to PI-4 and Down, Left and Right to PI-3 to PI-1
 * along the bottom. The clock and the parallel/serial control come in on
 * the right. Q6 and Q7 are not wired in the controller, and the serial
 * input is tied to ground.
 *
 * No one has published a traced 4021, so the stages' places are the
 * order the register shifts in, not one die's layout.
 *
 * - https://www.nesdev.org/wiki/4021
 * - https://www.nesdev.org/wiki/Standard_controller
 */

import type { Box } from "./die";
import { padRow, placePads, span, type FloorPlan } from "./floorplan";

export const PAD_DIE_WIDTH = 1100;
export const PAD_DIE_HEIGHT = 560;

const DIE = span(8, 8, PAD_DIE_WIDTH - 8, PAD_DIE_HEIGHT - 8);

/** Stage `stage` of the drawing (0, the output, at the left, to 7): the 4021's stage 8 − `stage`. */
export function stageBox(stage: number): Box {
  return { x: 96 + stage * 110, y: 200, width: 98, height: 140 };
}

/** The 4021's pins, in order round the die from pin 1. */
const PADS = placePads(DIE, 30, [
  ...padRow("left", ["PI-8", "Q6", "Q8", "PI-4"], 0.2, 0.8),
  ...padRow("bottom", ["PI-3", "PI-2", "PI-1", "VSS"], 0.2, 0.8),
  ...padRow("right", ["P/S", "CLK", "SER", "Q7"], 0.8, 0.2),
  ...padRow("top", ["PI-5", "PI-6", "PI-7", "VDD"], 0.8, 0.2),
]);

/** A 4021's die, around and under its stages. */
export const PAD_PLAN: FloorPlan = {
  width: PAD_DIE_WIDTH,
  height: PAD_DIE_HEIGHT,
  dies: [DIE],
  padSize: 30,
  pads: PADS,
  regions: [{ ...span(930, 420, 1020, 495), label: "load · shift" }],
  outlines: [],
  parts: [],
  marks: [],
  buses: [
    // Each parallel input to its stage, along the top, the left and the bottom, nested so none
    // cross; each joins its pad beside the pad's name.
    "M456 44V110H255V200",
    "M672 44V140H365V200",
    "M889 44V170H475V200",
    "M44 105H145V200",
    "M44 431H80V355H585V340",
    "M239 516V370H695V340",
    "M456 516V400H805V340",
    "M672 516V430H915V340",
    // Stage 8 out to Q8; the serial input into stage 1; the clock and the load control.
    "M96 270H86V322H44",
    "M1056 214H990V270H964",
    "M1056 322H1026V440H1020",
    "M1056 455H1020",
  ],
  textures: [],
};
