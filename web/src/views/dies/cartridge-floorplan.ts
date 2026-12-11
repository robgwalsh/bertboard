/**
 * The cartridge as the cartridge view draws it: its circuit board, the
 * side with the label, where most of an NES cartridge's chips are, with
 * the edge connector along the top as it sits in the console's slot on
 * the mainboard.
 *
 * That face carries pins 1 to 36, which run from 1 at the left to 36 at
 * the right seen this way up: the CPU's address pins first, then the
 * expansion pins, then the PPU's address and data pins, and the lockout
 * chip's at the far end. So program ROM sits over the CPU's pins, character
 * memory over the PPU's, the mapper between them, and the lockout chip by
 * its own. Pins 37 to 72, on the back, carry the rest of both buses.
 *
 * Every board places its parts its own way; this is the arrangement the
 * connector suggests, not one board's layout.
 *
 * - https://www.nesdev.org/wiki/Cartridge_connector
 */

import type { Cartridge } from "../../emulator";
import { COLUMNS } from "../cartridge-connector";
import type { CartridgeBlock } from "./cartridge";
import type { Box } from "./die";
import {
  dipPins,
  placePads,
  span,
  type DieRegion,
  type FloorPlan,
  type PadPlace,
} from "./floorplan";

export const CARTRIDGE_WIDTH = 1320;
export const CARTRIDGE_HEIGHT = 560;

const BOARD = span(8, 8, CARTRIDGE_WIDTH - 8, CARTRIDGE_HEIGHT - 8);

/** The label side's 36 pins, 1 to 36; on its other face, behind each, are pins 37 to 72. */
const FRONT_PINS = COLUMNS.map((column) => column.front.name);

/** Where along the board's top edge the connector's first and last fingers are. */
const FIRST_FINGER = 0.04;
const LAST_FINGER = 0.96;

const FINGERS: readonly PadPlace[] = FRONT_PINS.map((name, index) => [
  "top",
  name,
  FIRST_FINGER + ((LAST_FINGER - FIRST_FINGER) * index) / (FRONT_PINS.length - 1),
]);

/** The x of pin `pin` (1–36)'s finger. */
function fingerX(pin: number): number {
  return Math.round(
    BOARD.x +
      BOARD.width *
        (FIRST_FINGER + ((LAST_FINGER - FIRST_FINGER) * (pin - 1)) / (FRONT_PINS.length - 1)),
  );
}

/** Where the parts sit, under the connector's names. */
const TOP = 170;

/** The cartridge's chips, as the view's units: program ROM, the mapper if it has one, character memory. */
export function cartridgeBoxes(hasMapper: boolean): Partial<Record<CartridgeBlock, Box>> {
  return hasMapper
    ? {
        prg: span(fingerX(1), TOP, fingerX(15) + 10, TOP + 190),
        mapper: span(fingerX(15) + 24, TOP + 30, fingerX(22) - 14, TOP + 160),
        chr: span(fingerX(22), TOP, fingerX(33) + 10, TOP + 190),
      }
    : {
        prg: span(fingerX(1), TOP, fingerX(17), TOP + 190),
        chr: span(fingerX(20), TOP, fingerX(33) + 10, TOP + 190),
      };
}

/** The board around and under `cartridge`'s chips. */
export function cartridgePlan(cartridge: Cartridge): FloorPlan {
  const boxes = cartridgeBoxes(cartridge.bankingChip !== undefined);
  const lockout = span(fingerX(34) - 20, TOP + 20, BOARD.x + BOARD.width - 16, TOP + 120);
  const ram = span(fingerX(1), TOP + 236, fingerX(9), TOP + 330);
  const battery = span(fingerX(10), TOP + 236, fingerX(15) + 10, TOP + 330);
  const regions: DieRegion[] = [{ ...lockout, label: "CIC lockout" }];
  if (cartridge.prgRamLength > 0) {
    regions.push({ ...ram, label: `PRG RAM · ${String(cartridge.prgRamLength / 1024)} KiB` });
  }
  if (cartridge.battery) {
    regions.push({ ...battery, label: "battery" });
  }
  const pins = [boxes.prg, boxes.chr].flatMap((box) =>
    box === undefined ? [] : [{ kind: "pins" as const, path: dipPins(box, 14) }],
  );
  const middle = (box: Box | undefined) =>
    box === undefined ? 0 : Math.round(box.x + box.width / 2);
  return {
    width: CARTRIDGE_WIDTH,
    height: CARTRIDGE_HEIGHT,
    dies: [BOARD],
    board: true,
    padSize: 22,
    pads: placePads(BOARD, 22, FINGERS),
    regions,
    outlines: [],
    parts: [],
    marks: [
      {
        label:
          "pins 37–72, behind: CPU D0–D7, A12–A14, M2, /ROMSEL · PPU A7–A13, D4–D7, /WR · CIRAM /CE · CIC CLK, +RST",
        x: BOARD.x + 16,
        y: BOARD.y + BOARD.height - 14,
      },
    ],
    buses: [
      // Each chip's bus up to its pins, the lockout chip's to its own, and the mapper's to
      // both buses, whose writes it hears and whose banks it switches.
      `M${String(middle(boxes.prg))} 118V${String(TOP - 10)}`,
      `M${String(middle(boxes.chr))} 118V${String(TOP - 10)}`,
      `M${String(middle(lockout))} 118V${String(lockout.y)}`,
      ...(boxes.mapper === undefined || boxes.prg === undefined || boxes.chr === undefined
        ? []
        : [
            `M${String(boxes.prg.x + boxes.prg.width)} ${String(TOP + 95)}H${String(boxes.mapper.x)}`,
            `M${String(boxes.mapper.x + boxes.mapper.width)} ${String(TOP + 95)}H${String(boxes.chr.x)}`,
          ]),
    ],
    textures: pins,
  };
}
