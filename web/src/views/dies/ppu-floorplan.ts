/**
 * The 2C02's die as the PPU view draws it: the floor plan of a real
 * RP2C02G, with its 40 bond pads around the edge and its units where
 * Quietust's traced layout and the Breaking NES project's map of it have
 * them.
 *
 * The CPU's side of the chip is along the top and right: its chip select
 * and three address pins at the top left, its eight data pins round the
 * top right corner, and the register decoder under the address pins. The
 * left half holds the picture's timing and colour: the video generator
 * down the left edge, the horizontal and vertical counters and the
 * decoder that turns their counts into the rendering's signals, and the
 * palette RAM below them. Sprite evaluation and the control registers fill
 * the middle, with the priority multiplexer under them. OAM, the sprite
 * memory, is the big array in the top right, its two halves (bits 7–4 and
 * 3–0) either side of its column decoder, with its buffer down its left
 * side. The eight sprite units stand side by side along the bottom left
 * under their priority decoder, and the background's half of the
 * rendering (the v and t registers and the shift registers that draw
 * tiles) fills the bottom right, by the PPU's own address and data pins.
 *
 * Positions are measured on Quietust's region map (1600 units across the
 * whole die) and stretched to leave room for words; each unit's parts
 * keep their arrangement, scaled into the room under its name.
 *
 * - https://www.qmtpro.com/~nes/chipimages/#rp2c02g
 * - https://github.com/emu-russia/breaks (Breaking NES: the PPU)
 */

import type { Box } from "./die";
import {
  cells,
  fitInto,
  partsUnderWords,
  roomUnderWords,
  placePads,
  rows,
  span,
  tangle,
  type DieRegion,
  type FloorPlan,
  type PadPlace,
  type PartPlace,
} from "./floorplan";
import type { PpuBlock } from "./ppu";

/** The drawing's size, in its own units. */
export const PPU_DIE_WIDTH = 1360;
export const PPU_DIE_HEIGHT = 1240;

const DIE: Box = { x: 8, y: 8, width: PPU_DIE_WIDTH - 16, height: PPU_DIE_HEIGHT - 16 };

/** The units, in the order they are drawn and tabbed through: the CPU's way in, then left to right, top to bottom. */
export const PPU_BLOCKS: readonly PpuBlock[] = [
  "video",
  "port",
  "evaluation",
  "oam",
  "palette",
  "mux",
  "sprites",
  "scroll",
  "background",
];

/** OAM's place in the drawing, which its cells' texture follows. */
const OAM_BOX = span(960, 120, 1272, 720);

export const PPU_BOXES: Readonly<Record<PpuBlock, Box>> = {
  video: span(88, 150, 228, 560),
  port: span(392, 150, 560, 300),
  evaluation: span(575, 150, 890, 470),
  oam: OAM_BOX,
  palette: span(88, 574, 560, 740),
  mux: span(575, 574, 890, 700),
  sprites: span(88, 752, 720, 1100),
  scroll: span(920, 760, 1272, 940),
  background: span(920, 952, 1272, 1170),
};

/** How many lines of words each unit has under its name, for placing its parts under them. */
const LINES: Readonly<Record<PpuBlock, number>> = {
  video: 2,
  port: 2,
  evaluation: 1,
  oam: 2,
  palette: 2,
  mux: 0,
  sprites: 1,
  scroll: 2,
  background: 1,
};

/** A unit's parts, from its box on the region map and theirs. */
function partsOf(block: PpuBlock, source: Box, parts: readonly PartPlace[]): DieRegion[] {
  return partsUnderWords(PPU_BOXES[block], LINES[block], source, parts);
}

/** The eight sprite units' columns on the region map, sprite 0 at the left. */
const SPRITE_COLUMNS: readonly PartPlace[] = Array.from({ length: 8 }, (_, n) => [
  `sprite ${String(n)}`,
  span(175 + 71.25 * n, 910, 175 + 71.25 * (n + 1), 1279),
]);

/** OAM's two halves and its column decoder, on the region map. */
const OAM_SOURCE = span(1075, 218, 1409, 841);
const OAM_HIGH = span(1075, 218, 1409, 509);
const OAM_LOW = span(1075, 568, 1409, 841);

/** Where a box on the region map's OAM is drawn. */
const inOam = fitInto(OAM_SOURCE, roomUnderWords(OAM_BOX, LINES.oam));

const PARTS: readonly DieRegion[] = [
  ...partsOf("video", span(173, 187, 253, 827), [["DAC", span(186, 376, 217, 590), "vertical"]]),
  ...partsOf("oam", OAM_SOURCE, [
    ["bits 7–4", OAM_HIGH],
    ["column decoder", span(1075, 514, 1409, 564)],
    ["bits 3–0", OAM_LOW],
  ]),
  ...partsOf("palette", span(186, 662, 536, 837), [
    ["colour buffer", span(197, 662, 536, 705)],
    ["palette RAM", span(186, 705, 500, 837)],
    ["decoders", span(500, 705, 536, 837), "vertical"],
  ]),
  ...partsOf("sprites", span(175, 839, 786, 1279), [
    ["priority decoder", span(175, 839, 786, 900)],
    ...SPRITE_COLUMNS,
  ]),
  ...partsOf("scroll", span(963, 1031, 1368, 1167), [
    ["v", span(1039, 1031, 1368, 1096)],
    ["t · fine x", span(963, 1125, 1368, 1167)],
  ]),
  ...partsOf("background", span(963, 1180, 1368, 1300), [
    ["tile shift registers", span(1050, 1244, 1363, 1290)],
  ]),
];

/** The horizontal and vertical counters' decoder: random logic. */
const HV_DECODER = span(240, 320, 560, 560);

const REGIONS: readonly DieRegion[] = [
  { ...span(240, 150, 310, 306), label: "H counter", vertical: true },
  { ...span(318, 150, 384, 306), label: "V counter", vertical: true },
  { ...HV_DECODER, label: "H/V decoder" },
  { ...span(575, 482, 890, 562), label: "control registers" },
  { ...span(900, 120, 950, 720), label: "OAM buffer", vertical: true },
  { ...span(712, 1112, 900, 1176), label: "address control" },
];

/**
 * Where the pads are on the traced die, as fractions of its width or
 * height along their edge. The trace names the EXT pins S0–S3 and the
 * video output VID; /INT is the NMI line, /CE the chip select.
 */
const PAD_PLACES: readonly PadPlace[] = [
  ["top", "EXT1", 0.071],
  ["top", "EXT0", 0.147],
  ["top", "/CE", 0.255],
  ["top", "A0", 0.319],
  ["top", "A1", 0.389],
  ["top", "A2", 0.517],
  ["top", "D7", 0.697],
  ["top", "D6", 0.773],
  ["top", "D5", 0.849],
  ["top", "D4", 0.925],
  ["right", "D3", 0.12],
  ["right", "D2", 0.203],
  ["right", "D1", 0.286],
  ["right", "D0", 0.37],
  ["right", "R/W", 0.452],
  ["right", "VCC", 0.539],
  ["right", "ALE", 0.617],
  ["right", "AD0", 0.7],
  ["right", "AD1", 0.783],
  ["right", "AD2", 0.866],
  ["bottom", "A12", 0.062],
  ["bottom", "A11", 0.136],
  ["bottom", "A10", 0.21],
  ["bottom", "A9", 0.284],
  ["bottom", "A8", 0.359],
  ["bottom", "AD7", 0.623],
  ["bottom", "AD6", 0.699],
  ["bottom", "AD5", 0.775],
  ["bottom", "AD4", 0.851],
  ["bottom", "AD3", 0.927],
  ["left", "EXT2", 0.115],
  ["left", "EXT3", 0.198],
  ["left", "CLK", 0.285],
  ["left", "/INT", 0.374],
  ["left", "GND", 0.45],
  ["left", "VID", 0.574],
  ["left", "/RST", 0.658],
  ["left", "/WR", 0.727],
  ["left", "/RD", 0.797],
  ["left", "A13", 0.867],
];

/** The 2C02's die, around and under its units. */
export const PPU_PLAN: FloorPlan = {
  width: PPU_DIE_WIDTH,
  height: PPU_DIE_HEIGHT,
  dies: [DIE],
  padSize: 30,
  pads: placePads(DIE, 30, PAD_PLACES),
  regions: REGIONS,
  outlines: [],
  parts: PARTS,
  marks: [],
  buses: [
    // The CPU's data bus, from the register decoder round to the data pins.
    "M476 150V110H1284V470",
  ],
  textures: [
    { kind: "tangle", path: tangle(HV_DECODER, 70, 2002) },
    { kind: "tangle", path: tangle(PPU_BOXES.evaluation, 60, 2102) },
    // OAM's cells: each half 128 bytes of four bits.
    { kind: "rows", path: cells(inOam(OAM_HIGH), 16, 8) },
    { kind: "rows", path: cells(inOam(OAM_LOW), 16, 8) },
    { kind: "rows", path: rows(PPU_BOXES.scroll, 15) },
  ],
};
