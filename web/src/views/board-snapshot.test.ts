import { writeFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { it } from "vitest";
import { BoardArt } from "../components/hardware/BoardArt";
import { TracedArt } from "../components/hardware/TracedArt";
import type { Box } from "./dies/die";
import type { TracedBoard } from "./board-trace";
import {
  CHIP_SHAPES,
  LOGIC_CHIPS,
  MAINBOARD,
  MAINBOARD_CHIPS,
  PCB,
  RF,
  footprintOf,
} from "./motherboard";
import { drawTraced } from "./traced-board";

/**
 * Not a test of its own: with BOARD_SNAPSHOT naming a file, writes what
 * scripts/review-board.sh compares with the photograph of the board
 * BOARD_NAME names (traced into `views/traced/<board>.ts`): its static art
 * as SVG, the box of the drawing it is in, the region of the config it was
 * traced from, the boxes the drawing covers with its own parts (left out of
 * the scores) and its chips' outlines, and how the drawing scales the
 * photograph. The NES-CPU-07 is the mainboard as the Hardware panel draws
 * it; any other board is drawn alone, by `TracedArt`, from its region `main`.
 */
const OUT = process.env["BOARD_SNAPSHOT"];
const NAME = process.env["BOARD_NAME"] ?? "nes-cpu-07";

/** Where a board drawn alone is drawn: as wide as the mainboard, inset as it is. */
const FRAME = { left: 16, top: 16, width: 884 };

interface Snapshot {
  readonly art: string;
  readonly view: readonly [number, number, number, number];
  readonly region: string;
  readonly board: Box;
  readonly exclude: readonly Box[];
  readonly chips: readonly Box[];
  readonly scale: number;
  readonly origin: readonly [number, number];
}

function mainboard(): Snapshot {
  return {
    art: renderToStaticMarkup(createElement(BoardArt)),
    // The board, the RF modulator below its corner, and a margin.
    view: [0, 0, 1040, 760],
    region: "main",
    board: PCB,
    // The RF modulator's box covers the board's corner.
    exclude: [RF],
    chips: [
      ...MAINBOARD_CHIPS.map((chip) => footprintOf(CHIP_SHAPES[chip])),
      ...LOGIC_CHIPS.map(footprintOf),
    ],
    scale: MAINBOARD.scale,
    origin: MAINBOARD.toBoard([0, 0]),
  };
}

const TRACED = import.meta.glob<Readonly<Record<string, TracedBoard>>>("./traced/*.ts", {
  eager: true,
});

function alone(name: string): Snapshot {
  const board = TRACED[`./traced/${name}.ts`]?.["MAIN_TRACED"];
  if (board === undefined) {
    throw new Error(`no region "main" traced for ${name}`);
  }
  const drawing = drawTraced(board, FRAME);
  const edge = drawing.placed("board");
  const chips = Object.keys(board.places)
    .filter((place) => place !== "board")
    .map(drawing.placed);
  return {
    art: renderToStaticMarkup(
      createElement(TracedArt, {
        drawing,
        pads: drawing.pads,
        padRadius: drawing.padRadius,
        passives: drawing.passives.map(({ passive }) => passive),
      }),
    ),
    view: [0, 0, edge.width + 2 * FRAME.left, edge.height + 2 * FRAME.top],
    region: "main",
    board: edge,
    exclude: [],
    chips,
    scale: drawing.scale,
    origin: drawing.toBoard([0, 0]),
  };
}

it.runIf(OUT !== undefined)("writes the board's snapshot for review", () => {
  writeFileSync(OUT ?? "", JSON.stringify(NAME === "nes-cpu-07" ? mainboard() : alone(NAME)));
});
