import { describe, expect, it } from "vitest";
import { flightTo, momentOf } from "./zoom-flight";

const onBoard = { left: 100, top: 400, width: 270, height: 70 };
const opened = { left: -900, top: 80, width: 2970, height: 770 };

/** Where the middle of `box` is, drawn `scale` times its size about the flight's point. */
function middleAt(box: typeof onBoard, scale: number, about: { x: number; y: number }) {
  return {
    x: about.x + (box.left + box.width / 2 - about.x) * scale,
    y: about.y + (box.top + box.height / 2 - about.y) * scale,
  };
}

describe("a flight between the board and a part", () => {
  const flight = flightTo(onBoard, opened);

  it("starts on the board as it is and ends on the part as it is", () => {
    expect(momentOf(flight, 0)).toMatchObject({ board: 1, partOpacity: 0, covered: 0 });
    expect(momentOf(flight, 1)).toMatchObject({ part: 1, partOpacity: 1, covered: 1 });
  });

  it("keeps the part's drawing exactly over the part on the board all the way", () => {
    for (const time of [0, 0.2, 0.5, 0.8, 1]) {
      const { board, part } = momentOf(flight, time);
      expect(onBoard.width * board).toBeCloseTo(opened.width * part, 5);
      const one = middleAt(onBoard, board, flight);
      const other = middleAt(opened, part, flight);
      expect(one.x).toBeCloseTo(other.x, 5);
      expect(one.y).toBeCloseTo(other.y, 5);
    }
  });

  it("has a point to move about even when the part hardly grows", () => {
    const { x, y } = flightTo(onBoard, { ...onBoard, left: 130 });
    expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
  });
});
