import { describe, expect, it } from "vitest";
import { DOCKED_WIDTH, TOOLTIP_GAP, dockTooltip, dockedWidth, placeTooltip } from "./tooltip-place";

const VIEWPORT = { width: 1000, height: 800 };
const SIZE = { width: 300, height: 200 };

describe("placeTooltip", () => {
  it("goes below its anchor, centred, when it fits", () => {
    const anchor = { left: 400, top: 100, width: 100, height: 50 };
    expect(placeTooltip(anchor, SIZE, VIEWPORT)).toEqual({
      left: 300,
      top: 150 + TOOLTIP_GAP,
    });
  });

  it("goes above when there is no room below", () => {
    const anchor = { left: 400, top: 650, width: 100, height: 50 };
    expect(placeTooltip(anchor, SIZE, VIEWPORT).top).toBe(650 - TOOLTIP_GAP - 200);
  });

  it("goes above when asked, and below when there is no room above", () => {
    const anchor = { left: 400, top: 650, width: 100, height: 50 };
    expect(placeTooltip(anchor, SIZE, VIEWPORT, "above")).toEqual({
      left: 300,
      top: 650 - TOOLTIP_GAP - 200,
    });
    const nearTop = { left: 400, top: 100, width: 100, height: 50 };
    expect(placeTooltip(nearTop, SIZE, VIEWPORT, "above").top).toBe(150 + TOOLTIP_GAP);
  });

  it("takes the roomier side when neither fits, kept inside the window", () => {
    const tall = { width: 300, height: 700 };
    const nearTop = { left: 400, top: 100, width: 100, height: 50 };
    expect(placeTooltip(nearTop, tall, VIEWPORT).top).toBe(800 - TOOLTIP_GAP - 700);
    const nearBottom = { left: 400, top: 600, width: 100, height: 50 };
    expect(placeTooltip(nearBottom, tall, VIEWPORT).top).toBe(TOOLTIP_GAP);
  });

  it("stays inside the window's sides", () => {
    const left = { left: 0, top: 100, width: 40, height: 40 };
    expect(placeTooltip(left, SIZE, VIEWPORT).left).toBe(TOOLTIP_GAP);
    const right = { left: 980, top: 100, width: 20, height: 40 };
    expect(placeTooltip(right, SIZE, VIEWPORT).left).toBe(1000 - TOOLTIP_GAP - 300);
  });

  it("keeps to the left edge when it is wider than the window", () => {
    const anchor = { left: 100, top: 100, width: 40, height: 40 };
    expect(placeTooltip(anchor, { width: 2000, height: 100 }, VIEWPORT).left).toBe(TOOLTIP_GAP);
  });
});

describe("dockTooltip", () => {
  const frame = { left: 100, top: 50, width: 700, height: 600 };
  const high = { left: 400, top: 100, width: 60, height: 40 };
  const low = { left: 400, top: 600, width: 60, height: 40 };

  it("docks centred at its frame's foot", () => {
    expect(dockTooltip(frame, high, SIZE, VIEWPORT)).toEqual({
      left: 450 - 150,
      top: 650 - TOOLTIP_GAP - 200,
    });
  });

  it("stays put wherever the part it describes is, until it would cover it", () => {
    const elsewhere = { left: 120, top: 300, width: 40, height: 40 };
    expect(dockTooltip(frame, elsewhere, SIZE, VIEWPORT)).toEqual(
      dockTooltip(frame, high, SIZE, VIEWPORT),
    );
  });

  it("goes to its frame's head, centred, when the foot would cover the part", () => {
    expect(dockTooltip(frame, low, SIZE, VIEWPORT)).toEqual({ left: 300, top: 50 + TOOLTIP_GAP });
  });

  it("stays at the foot for a part low down but clear of it", () => {
    const corner = { left: 110, top: 600, width: 40, height: 40 };
    expect(dockTooltip(frame, corner, SIZE, VIEWPORT).top).toBe(650 - TOOLTIP_GAP - 200);
  });

  it("stays at the foot when the head would cover the part as well", () => {
    const tall = { left: 400, top: 60, width: 60, height: 580 };
    expect(dockTooltip(frame, tall, SIZE, VIEWPORT).top).toBe(650 - TOOLTIP_GAP - 200);
  });

  it("keeps to what the window shows of the frame", () => {
    const long = { ...frame, top: -100, height: 1200 };
    expect(dockTooltip(long, high, SIZE, VIEWPORT).top).toBe(800 - TOOLTIP_GAP - 200);
    const near = { left: 400, top: 650, width: 60, height: 40 };
    expect(dockTooltip(long, near, SIZE, VIEWPORT).top).toBe(TOOLTIP_GAP);
  });

  it("stays in the window when the frame is scrolled mostly out of it", () => {
    const above = { ...frame, top: -560 };
    expect(dockTooltip(above, high, SIZE, VIEWPORT).top).toBe(TOOLTIP_GAP);
  });
});

describe("dockedWidth", () => {
  it("is wide, but never wider than its frame less a gap each side", () => {
    expect(dockedWidth({ left: 0, top: 0, width: 2000, height: 500 })).toBe(DOCKED_WIDTH);
    expect(dockedWidth({ left: 0, top: 0, width: 400, height: 500 })).toBe(400 - 2 * TOOLTIP_GAP);
  });
});
