import { describe, expect, it } from "vitest";
import type { TracedBoard, TracedPart } from "./board-trace";
import { drawTraced } from "./traced-board";

/** A board 1000 pixels wide with nothing on it but `parts`. */
function boardWith(parts: readonly TracedPart[]): TracedBoard {
  return {
    places: { board: [100, 200, 1000, 500] },
    marks: {},
    holes: [],
    screws: [],
    parts,
    outline: [],
    contacts: [],
    plating: [],
    frame: [],
    patches: [],
    pours: [],
    traces: [],
    traceWidths: [],
    trackWidth: 8,
    pads: [],
    padRadius: 12,
    silk: [],
    silkWidth: 3,
    labels: [],
    curved: false,
    solder: [],
  };
}

describe("a traced part's legs", () => {
  // Drawn at a quarter of the photograph's size, its corner at (10, 20).
  const frame = { left: 10, top: 20, width: 250 };

  it("are soldered where the photograph has them, measured from the part", () => {
    const drawing = drawTraced(
      boardWith([
        {
          kind: "resistor",
          ref: "R1",
          at: [500, 400],
          legs: [
            [420, 404],
            [584, 400],
          ],
        },
      ]),
      frame,
    );
    const [part] = drawing.passives;
    expect(part?.passive.x).toBe(110);
    expect(part?.passive.y).toBe(70);
    expect(part?.passive.joints).toEqual([
      [-20, 1],
      [21, 0],
    ]);
    expect(part?.passive.jointRadius).toBe(3);
  });

  it("are none for a part whose joints the photograph does not show", () => {
    const drawing = drawTraced(boardWith([{ kind: "electrolytic", at: [500, 400] }]), frame);
    expect(drawing.passives[0]?.passive.joints).toEqual([]);
  });
});
