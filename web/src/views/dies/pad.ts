/**
 * A standard controller's 4021 shift register, as the Hardware panel draws
 * it, as its die (`pad-floorplan.ts`): the buttons on its parallel inputs,
 * and what the register holds.
 *
 * - https://www.nesdev.org/wiki/Standard_controller
 * - https://www.nesdev.org/wiki/Controller_reading
 */

import { BUTTON_NAMES, Button } from "../../input/buttons";
import type { ControllerFrame } from "../controller-model";
import { heatOf, type CycleAt, type Die, type DieBlock } from "./die";
import { PAD_DIE_HEIGHT, PAD_DIE_WIDTH, stageBox } from "./pad-floorplan";

/** One stage of the shift register. */
export interface ShiftCell {
  /** Which stage, 0 (the output) to 7. */
  readonly stage: number;
  readonly bit: number;
  /** The button whose state it holds, or `filler` for the ones shifted in behind them. */
  readonly holds: string;
}

/**
 * How many times port `port` has shifted since the last strobe, at event
 * `at`, from the frame's reads; undefined if no strobe came this frame.
 */
export function shiftsSinceStrobe(
  frame: ControllerFrame,
  port: number,
  at: number,
): number | undefined {
  const strobe = frame.strobes.filter((index) => index <= at).at(-1);
  if (strobe === undefined) {
    return undefined;
  }
  const reads = (frame.ports[port]?.reads ?? []).filter(
    (read) => read.strobe === strobe && read.index <= at,
  );
  const last = reads.at(-1);
  if (last === undefined) {
    return 0;
  }
  return last.reported === undefined ? undefined : last.reported + 1;
}

/** The register's eight stages, bit 0 first: what each holds after `shifts` shifts. */
export function shiftCells(shift: number, shifts: number | undefined): ShiftCell[] {
  return Array.from({ length: 8 }, (_, stage) => {
    const position = shifts === undefined ? undefined : shifts + stage;
    return {
      stage,
      bit: (shift >> stage) & 1,
      holds: position === undefined ? "?" : (BUTTON_NAMES[position] ?? "filler"),
    };
  });
}

/** A stage of the register as drawn: 0 is the 4021's stage 8, the output, to 7, its stage 1. */
export type PadStage = `stage${0 | 1 | 2 | 3 | 4 | 5 | 6 | 7}`;

export const STAGES: readonly PadStage[] = [
  "stage0",
  "stage1",
  "stage2",
  "stage3",
  "stage4",
  "stage5",
  "stage6",
  "stage7",
];

/** The package pin of each stage's parallel input, PI-8 down to PI-1. */
const INPUT_PINS = [1, 15, 14, 13, 4, 5, 6, 7] as const;

/** What the controller view needs. */
export interface PadInput {
  /** The register's bits, stage 8 in bit 0. */
  readonly shift: number;
  /** The buttons held, as `Button` bits. */
  readonly held: number;
  /** Shifts since the strobe, if known. */
  readonly shifts: number | undefined;
  readonly frame: ControllerFrame;
  readonly port: 0 | 1;
  readonly cycle: CycleAt | undefined;
}

/**
 * The 4021 as its die: each stage with the button on its input, whether
 * held, and what it holds now. The output stage is lit by a read of the
 * port, every stage by a strobe, which loads them all; each glows with the
 * frame's reads and strobes, which move every stage at once.
 */
export function padDie({ shift, held, shifts, frame, port, cycle }: PadInput): Die<PadStage> {
  const reads = frame.ports[port].reads;
  const read = cycle !== undefined && reads.some((one) => one.index === cycle.index);
  const strobe = cycle !== undefined && frame.strobes.includes(cycle.index);
  const heat = heatOf(reads.length + frame.strobes.length);
  return {
    width: PAD_DIE_WIDTH,
    height: PAD_DIE_HEIGHT,
    blocks: shiftCells(shift, shifts).map((cell): DieBlock<PadStage> => {
      const name = BUTTON_NAMES[cell.stage];
      const button = name ?? "?";
      const pressed = name !== undefined && (held & Button[name]) !== 0;
      const input = 8 - cell.stage;
      return {
        id: STAGES[cell.stage] ?? "stage0",
        ...stageBox(cell.stage),
        tone: "pads",
        title: button,
        lines: [pressed ? "pressed" : "up", `bit ${String(cell.bit)}`, cell.holds],
        lit: strobe || (read && cell.stage === 0),
        heat,
        info: {
          name: `Stage ${String(input)}: ${button}`,
          part: `PI-${String(input)}, pin ${String(INPUT_PINS[cell.stage] ?? 0)}`,
          paragraphs: [
            `While the strobe is high this stage loads the ${button} button, which pulls its input low when pressed; the console inverts the line, so it reads a pressed button as 1.`,
            cell.stage === 0
              ? "This is the last stage: it drives Q8, the bit each read of the port takes."
              : `Each read shifts it on toward Q8; it holds ${cell.holds === "?" ? "an unknown button" : cell.holds} now.`,
          ],
          facts: [{ label: "Now", value: `${String(cell.bit)}, ${pressed ? "pressed" : "up"}` }],
        },
        opens: false,
      };
    }),
  };
}
