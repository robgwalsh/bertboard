import { describe, expect, it } from "vitest";
import type { ControllerFrame, PortActivity, PortRead } from "./controller-model";
import {
  CELLS_PER_LINE,
  columnName,
  MAX_LINES,
  MAX_NOTES,
  padsView,
  positionName,
  readLabel,
  shortName,
} from "./pads-view";

/** The columns of a poll's first eight reads, A to Right: as the buttons stand on the pad. */
const BUTTON_COLUMNS = [7, 6, 4, 5, 1, 2, 0, 3];

/** `count` reads after the strobe at `strobe`, from event `first` on, each reporting as asked. */
function poll(strobe: number, count: number, first = strobe + 1): PortRead[] {
  return Array.from({ length: count }, (_, n) => ({
    index: first + n,
    strobe,
    bit: 0,
    intended: n,
    reported: n,
  }));
}

function port(reads: readonly PortRead[]): PortActivity {
  return { reads, lost: [] };
}

function frame(one: readonly PortRead[], two: readonly PortRead[] = []): ControllerFrame {
  return { strobes: [0], ports: [port(one), port(two)] };
}

describe("names", () => {
  it("names the eight buttons, then counts the reads past them", () => {
    expect([0, 2, 7, 8, 9, 20, undefined].map(positionName)).toEqual([
      "A",
      "Select",
      "Right",
      "9th",
      "10th",
      "21st",
      "?",
    ]);
    expect([0, 2, 3, 7, 10, 11].map(shortName)).toEqual(["A", "Sel", "St", "Rt", "11th", "12th"]);
  });

  it("says when the controller reported another button than the one asked for", () => {
    const read = { index: 9, strobe: 1, bit: 1, intended: 0, reported: 0 };
    expect(readLabel(read)).toBe("Read for A: 1, held");
    expect(readLabel({ ...read, bit: 0, reported: 1 })).toBe(
      "Read for A: 0, not held, but the controller reported B",
    );
  });
});

describe("padsView", () => {
  it("starts each poll on a line of its own", () => {
    const view = padsView(frame([...poll(1, 8), ...poll(20, 8)]));
    expect(view.ports[0].cells.map((cell) => [cell.line, cell.column])).toEqual([
      ...BUTTON_COLUMNS.map((column) => [0, column]),
      ...BUTTON_COLUMNS.map((column) => [1, column]),
    ]);
    expect(view.lines).toBe(2);
    expect(view.notes).toBe(1);
    expect(view.ports[1].notes).toEqual([{ text: "not read this frame", warning: false }]);
  });

  it("carries a long poll on to the next line", () => {
    const view = padsView(frame(poll(1, CELLS_PER_LINE + 2)));
    expect(view.ports[0].cells.at(-1)).toMatchObject({ line: 1, column: 1 });
  });

  it("names the columns left to right as the buttons stand on the pad", () => {
    expect(Array.from({ length: 10 }, (_, column) => columnName(column))).toEqual([
      "Lt",
      "Up",
      "Dn",
      "Rt",
      "Sel",
      "St",
      "B",
      "A",
      "9th",
      "10th",
    ]);
  });

  it("heads the eight buttons' columns, and any reads past them drawn", () => {
    const view = padsView(frame(poll(1, 8), poll(1, 10)));
    expect(view.ports.map((port) => port.columns)).toEqual([8, 10]);
    expect(padsView(frame([])).ports[0].columns).toBe(0);
  });

  it("counts the reads before the frame's first strobe without drawing them", () => {
    const before = poll(0, 3).map((read) => ({
      ...read,
      strobe: undefined,
      intended: undefined,
      reported: undefined,
    }));
    const view = padsView(frame([...before, ...poll(10, 8)]));
    expect(view.ports[0].cells.map((cell) => [cell.line, cell.column])).toEqual(
      BUTTON_COLUMNS.map((column) => [0, column]),
    );
    expect(view.ports[0].notes).toEqual([{ text: "3 more reads not drawn", warning: false }]);
  });

  it("never has more notes than the zone keeps room for", () => {
    const reads = Array.from({ length: MAX_LINES + 3 }, (_, n) => poll(n * 20, 10)).flat();
    const shifted = reads.map((read) => ({ ...read, reported: (read.intended ?? 0) + 1 }));
    expect(padsView(frame(shifted)).notes).toBe(MAX_NOTES);
  });

  it("draws a few lines and counts the reads after them", () => {
    const reads = Array.from({ length: MAX_LINES + 3 }, (_, n) => poll(n * 20, 10)).flat();
    const view = padsView(frame(reads, poll(0, 1)));
    expect(view.ports[0].cells).toHaveLength(MAX_LINES * 10);
    expect(view.ports[0].notes).toEqual([{ text: "30 more reads not drawn", warning: false }]);
    expect(view.lines).toBe(MAX_LINES);
    expect(view.ports[1].notes).toEqual([]);
  });

  it("warns of the reads sample DMA shifted, drawn or not", () => {
    const [first, ...rest] = poll(1, 8);
    const shifted = first === undefined ? [] : [{ ...first, reported: 1 }, ...rest];
    expect(padsView(frame(shifted)).ports[0].notes).toEqual([
      { text: "sample DMA shifted 1 read: it got the next button", warning: true },
    ]);
  });

  it("needs a line for the notes even when nothing read the pads", () => {
    const view = padsView({ strobes: [], ports: [port([]), port([])] });
    expect(view).toMatchObject({ lines: 1, notes: 1 });
  });
});
