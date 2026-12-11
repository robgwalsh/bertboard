import { describe, expect, it } from "vitest";
import { BEND, cableRoute } from "./video-cable";

const ORIGIN = { left: 100, top: 50, width: 1000, height: 800 };

describe("cableRoute", () => {
  it("runs from the lead's end to the middle of the frame's left edge, bending halfway", () => {
    // The lead ends at (400, 250) and the frame's edge is at (600, 450), in the origin's terms.
    const lead = { left: 450, top: 300, width: 50, height: 0 };
    const frame = { left: 700, top: 300, width: 300, height: 400 };
    expect(cableRoute(lead, frame, ORIGIN)).toBe(
      `M400 250H${String(500 - BEND)}Q500 250 500 ${String(250 + BEND)}` +
        `V${String(450 - BEND)}Q500 450 ${String(500 + BEND)} 450H600`,
    );
  });

  it("bends up when the frame's middle is higher than the lead", () => {
    const lead = { left: 450, top: 600, width: 50, height: 0 };
    const frame = { left: 700, top: 100, width: 300, height: 400 };
    expect(cableRoute(lead, frame, ORIGIN)).toBe(
      `M400 550H${String(500 - BEND)}Q500 550 500 ${String(550 - BEND)}` +
        `V${String(250 + BEND)}Q500 250 ${String(500 + BEND)} 250H600`,
    );
  });

  it("bends no more than half the gap or the drop allow", () => {
    const lead = { left: 450, top: 300, width: 50, height: 0 };
    const near = { left: 520, top: 290, width: 300, height: 40 };
    // A 20 pixel gap and a 10 pixel drop: bends of 5.
    expect(cableRoute(lead, near, ORIGIN)).toBe(
      "M400 250H405Q410 250 410 255V255Q410 260 415 260H420",
    );
  });

  it("runs straight when the frame's middle is level with the lead", () => {
    const lead = { left: 450, top: 300, width: 50, height: 0 };
    const frame = { left: 700, top: 100, width: 300, height: 400 };
    expect(cableRoute(lead, frame, ORIGIN)).toBe("M400 250H600");
  });

  it("draws nothing while the board is hidden or the frame is not to its right", () => {
    const frame = { left: 700, top: 100, width: 300, height: 400 };
    const hidden = { left: 0, top: 0, width: 0, height: 0 };
    expect(cableRoute(hidden, frame, ORIGIN)).toBeUndefined();
    const lead = { left: 650, top: 300, width: 100, height: 0 };
    expect(cableRoute(lead, frame, ORIGIN)).toBeUndefined();
  });

  it("leaves from the nearest point of the board's place when the board is zoomed in", () => {
    // The lead runs on past the place's right edge, below its foot.
    const lead = { left: 450, top: 900, width: 900, height: 0 };
    const frame = { left: 1400, top: 300, width: 300, height: 400 };
    const place = { left: 150, top: 100, width: 1100, height: 700 };
    expect(cableRoute(lead, frame, ORIGIN, place)?.startsWith("M1150 750H")).toBe(true);
  });
});
