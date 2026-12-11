/**
 * The controllers as the Hardware panel draws them, below the board: each
 * port's reads this frame laid out in lines of cells under a header of the
 * buttons, one poll (the reads after a strobe) starting each line, and the
 * notes under them. Reads before the frame's first strobe are only counted,
 * as which button each was for is not known.
 *
 * https://www.nesdev.org/wiki/Standard_controller
 */

import { BUTTON_NAMES } from "../input/buttons";
import { BUTTON_COUNT, polls, type ControllerFrame, type PortRead } from "./controller-model";

/** Cells in a line: a poll of more reads than this carries on in the next. */
export const CELLS_PER_LINE = 14;

/** Lines drawn beside each pad at most; the reads after them are counted in a note. */
export const MAX_LINES = 4;

/** Notes under a port at most: reads not drawn, and reads sample DMA shifted. */
export const MAX_NOTES = 2;

/** Short names of the eight buttons, for a column's header. */
const SHORT_NAMES = ["A", "B", "Sel", "St", "Up", "Dn", "Lt", "Rt"] as const;

/**
 * The eight buttons' columns, by the order the pad reports them (A, B,
 * Select, Start, Up, Down, Left, Right), so they stand left to right as on
 * the pad beside them: the cross (Left, Up, Down, Right), Select, Start, B, A.
 */
const BUTTON_COLUMNS = [7, 6, 4, 5, 1, 2, 0, 3] as const;

/** What heads `column`: a button, or which read past the eighth it holds. */
export function columnName(column: number): string {
  const position = BUTTON_COLUMNS.findIndex((at) => at === column);
  return shortName(position === -1 ? column : position);
}

/** The button at `position`, by name, or which read past the eighth it is. */
export function positionName(position: number | undefined): string {
  if (position === undefined) {
    return "?";
  }
  return BUTTON_NAMES[position] ?? ordinal(position + 1);
}

/** The button at `position` in a few letters, as its column's header shows it. */
export function shortName(position: number | undefined): string {
  if (position === undefined) {
    return "?";
  }
  return SHORT_NAMES[position] ?? ordinal(position + 1);
}

function ordinal(n: number): string {
  const tens = n % 100;
  const suffix = tens >= 11 && tens <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${String(n)}${suffix}`;
}

/** What a read was for and what it got, for a screen reader. */
export function readLabel(read: PortRead): string {
  const asked = positionName(read.intended);
  const held = read.bit === 1 ? "1, held" : "0, not held";
  const wrong =
    read.intended !== read.reported
      ? `, but the controller reported ${positionName(read.reported)}`
      : "";
  return `Read for ${asked}: ${held}${wrong}`;
}

/** Whether sample DMA made the controller report another button than the one asked for. */
export function isMisread(read: PortRead): boolean {
  return read.intended !== read.reported;
}

/** Whether the program read past the eight buttons, where a pad reports 1. */
export function isExtra(read: PortRead): boolean {
  return (read.intended ?? 0) >= BUTTON_COUNT;
}

/** One read's cell: its line beside the pad and its column, the button's own for the first eight reads of a poll. */
export interface PadCell {
  readonly read: PortRead;
  readonly line: number;
  readonly column: number;
}

/** A line of text under a port's cells. */
export interface PadNote {
  readonly text: string;
  /** Whether it warns of reads that got the wrong button. */
  readonly warning: boolean;
}

/** One port's reads as drawn. */
export interface PortView {
  readonly cells: readonly PadCell[];
  /** Columns the header names: the eight buttons, and any reads past them that are drawn; none without cells. */
  readonly columns: number;
  readonly notes: readonly PadNote[];
}

/** Both ports' reads as drawn, and how much room the tallest needs. */
export interface PadsView {
  readonly ports: readonly [PortView, PortView];
  /** Lines of cells beside the pads: the most either port has, and at least one. */
  readonly lines: number;
  /** Notes under the cells: the most either port has. */
  readonly notes: number;
}

function plural(count: number, one: string, many: string): string {
  return `${String(count)} ${count === 1 ? one : many}`;
}

function portView(reads: readonly PortRead[]): PortView {
  const cells: PadCell[] = [];
  let line = 0;
  for (const poll of polls(reads.filter((read) => read.intended !== undefined))) {
    for (const [index, read] of poll.entries()) {
      const offset = index % CELLS_PER_LINE;
      if (index > 0 && offset === 0) {
        line++;
      }
      if (line >= MAX_LINES) {
        break;
      }
      cells.push({ read, line, column: BUTTON_COLUMNS[index] ?? offset });
    }
    line++;
    if (line >= MAX_LINES) {
      break;
    }
  }

  const notes: PadNote[] = [];
  if (reads.length === 0) {
    notes.push({ text: "not read this frame", warning: false });
  }
  const hidden = reads.length - cells.length;
  if (hidden > 0) {
    notes.push({ text: `${plural(hidden, "more read", "more reads")} not drawn`, warning: false });
  }
  const wrong = reads.filter(isMisread).length;
  if (wrong > 0) {
    notes.push({
      text: `sample DMA shifted ${plural(wrong, "read", "reads")}: ${wrong === 1 ? "it" : "each"} got the next button`,
      warning: true,
    });
  }
  const columns =
    cells.length === 0 ? 0 : Math.max(BUTTON_COUNT, ...cells.map((cell) => cell.column + 1));
  return { cells, columns, notes };
}

/** Lays out the frame's reads of both ports for the Hardware panel. */
export function padsView(frame: ControllerFrame): PadsView {
  const ports = [portView(frame.ports[0].reads), portView(frame.ports[1].reads)] as const;
  const linesOf = (port: PortView) => Math.max(0, ...port.cells.map((cell) => cell.line + 1));
  return {
    ports,
    lines: Math.max(1, ...ports.map(linesOf)),
    notes: Math.max(...ports.map((port) => port.notes.length)),
  };
}
