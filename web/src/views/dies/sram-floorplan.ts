/**
 * A 2 KiB static RAM's die, as the work RAM and video RAM views draw it:
 * the NES has two, one on each bus, both of the 6116 kind (2048 × 8 bits,
 * 24 pins).
 *
 * Its 16,384 cells are one array of 128 rows by 128 columns: a row holds
 * 16 bytes, so a 256-byte page is 16 rows. The row decoder runs down the
 * array's side, picking one row from seven address bits; under the array
 * the column decoder and the sense amplifiers pick a byte's eight cells
 * from the other four, and the data buffers by the data pins drive them
 * in or out. The control logic for /CE, /OE and /WE sits by those pins.
 * The pads follow the package's pins round the die, as a die is bonded:
 * pin 1 (A7) at the top left, down the left side and along the bottom to
 * GND, then up the right and back along the top to VCC.
 *
 * No one has published a traced 6116, so this is the organisation every
 * such SRAM shares, not one die's layout; the drawing puts the rows in
 * address order, a page to a band, where a real decoder may order them
 * otherwise.
 *
 * - https://www.nesdev.org/wiki/CPU_memory_map
 * - https://www.nesdev.org/wiki/PPU_nametables
 */

import type { Box } from "./die";
import { cells, padRow, placePads, rows, span, type DieRegion, type FloorPlan } from "./floorplan";

export const SRAM_DIE_WIDTH = 1000;
export const SRAM_DIE_HEIGHT = 920;

const DIE: Box = { x: 8, y: 8, width: SRAM_DIE_WIDTH - 16, height: SRAM_DIE_HEIGHT - 16 };

/** The cell array: 128 rows of 128 cells. */
export const ARRAY: Box = span(170, 120, 880, 760);

/** The array's band for page `page` (0–7) of the 2 KiB: 16 rows. */
export function pageBand(page: number): Box {
  const height = ARRAY.height / 8;
  return { x: ARRAY.x, y: ARRAY.y + page * height, width: ARRAY.width, height };
}

const ROW_DECODER = span(96, 120, 160, 760);
const COLUMNS = span(170, 770, 880, 810);

const REGIONS: readonly DieRegion[] = [
  { ...ROW_DECODER, label: "row decoder", vertical: true },
  { ...COLUMNS, label: "column decoder · sense amplifiers" },
  { ...span(96, 770, 160, 856), label: "address", vertical: true },
  { ...span(600, 818, 880, 856), label: "data buffers" },
  { ...span(600, 68, 880, 108), label: "control: /CE /OE /WE" },
];

/** The 6116's pins, in order round the die from pin 1. */
const PADS = placePads(DIE, 30, [
  ...padRow("left", ["A7", "A6", "A5", "A4", "A3", "A2"], 0.14, 0.86),
  ...padRow("bottom", ["A1", "A0", "D0", "D1", "D2", "GND"], 0.14, 0.86),
  ...padRow("right", ["D3", "D4", "D5", "D6", "D7", "/CE"], 0.86, 0.14),
  ...padRow("top", ["A10", "/OE", "/WE", "A9", "A8", "VCC"], 0.86, 0.14),
]);

/** A 6116's die, around and under the array's bands. */
export const SRAM_PLAN: FloorPlan = {
  width: SRAM_DIE_WIDTH,
  height: SRAM_DIE_HEIGHT,
  dies: [DIE],
  padSize: 30,
  pads: PADS,
  regions: REGIONS,
  outlines: [],
  parts: [],
  marks: [],
  buses: [],
  textures: [
    // The array's cells, a square to four rows by four columns, and the row decoder's lines.
    { kind: "rows", path: cells(ARRAY, 31, 31) },
    { kind: "rows", path: rows(ROW_DECODER, 31) },
  ],
};
