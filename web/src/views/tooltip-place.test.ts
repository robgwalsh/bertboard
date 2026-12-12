import { describe, expect, it } from "vitest";
import { DRAWER_WIDTH, TOOLTIP_GAP, drawerWidth, placeDrawer, placeTooltip } from "./tooltip-place";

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

describe("placeDrawer", () => {
  const frame = { left: 100, top: 50, width: 700, height: 600 };
  const high = { left: 400, top: 100, width: 60, height: 40 };
  const low = { left: 400, top: 600, width: 60, height: 40 };

  it("comes out of the window's bottom edge, centred on its frame", () => {
    expect(placeDrawer(frame, high, SIZE, VIEWPORT)).toEqual({
      left: 450 - 150,
      top: 800 - 200,
      edge: "bottom",
    });
  });

  it("stays put wherever the part it describes is, until it would cover it", () => {
    const elsewhere = { left: 120, top: 300, width: 40, height: 40 };
    expect(placeDrawer(frame, elsewhere, SIZE, VIEWPORT)).toEqual(
      placeDrawer(frame, high, SIZE, VIEWPORT),
    );
  });

  it("comes out of the top edge when the bottom one would cover the part", () => {
    expect(placeDrawer(frame, low, SIZE, VIEWPORT)).toEqual({ left: 300, top: 0, edge: "top" });
  });

  it("keeps a gap from the part it explains", () => {
    const justAbove = { left: 400, top: 600 - TOOLTIP_GAP - 10, width: 60, height: 10 };
    expect(placeDrawer(frame, justAbove, SIZE, VIEWPORT).edge).toBe("bottom");
    const touching = { ...justAbove, top: justAbove.top + 1 };
    expect(placeDrawer(frame, touching, SIZE, VIEWPORT).edge).toBe("top");
  });

  it("stays at the bottom for a part low down but clear of it", () => {
    const corner = { left: 110, top: 700, width: 40, height: 40 };
    expect(placeDrawer(frame, corner, SIZE, VIEWPORT).edge).toBe("bottom");
  });

  it("stays at the bottom when the top would cover the part as well", () => {
    const tall = { left: 400, top: 60, width: 60, height: 700 };
    expect(placeDrawer(frame, tall, SIZE, VIEWPORT).edge).toBe("bottom");
  });

  it("is held inside the window across", () => {
    const right = { ...frame, left: 900 };
    expect(placeDrawer(right, high, SIZE, VIEWPORT).left).toBe(1000 - TOOLTIP_GAP - 300);
  });

  it("starts at the top of a window it is taller than", () => {
    expect(placeDrawer(frame, high, { width: 300, height: 900 }, VIEWPORT).top).toBe(0);
  });
});

describe("drawerWidth", () => {
  it("is wide, but never wider than its frame less a gap each side", () => {
    expect(drawerWidth({ left: 0, top: 0, width: 2000, height: 500 })).toBe(DRAWER_WIDTH);
    expect(drawerWidth({ left: 0, top: 0, width: 400, height: 500 })).toBe(400 - 2 * TOOLTIP_GAP);
  });
});
