import { describe, expect, it } from "vitest";
import {
  bringInto,
  FIT,
  MAX_SCALE,
  bounded,
  panBy,
  placeOf,
  transformOf,
  viewOnto,
  wheelFactor,
  zoomAt,
  zoomPercent,
} from "./pan-zoom";

describe("bounded", () => {
  it("zooms no further out than fitted, nor further in than the most", () => {
    expect(bounded({ x: 0, y: 0, scale: 0.5 })).toEqual(FIT);
    expect(bounded({ x: 0, y: 0, scale: 100 }).scale).toBe(MAX_SCALE);
  });

  it("never shows past the drawing's edges", () => {
    expect(bounded({ x: 0.3, y: -5, scale: 2 })).toEqual({ x: 0, y: -1, scale: 2 });
  });
});

describe("zoomPercent", () => {
  it("reads the fitted drawing as 100% and rounds the rest", () => {
    expect(zoomPercent(FIT)).toBe("100%");
    expect(zoomPercent({ x: 0, y: 0, scale: 1.5 })).toBe("150%");
    expect(zoomPercent({ x: 0, y: 0, scale: 1.2345 })).toBe("123%");
  });
});

describe("zoomAt", () => {
  it("keeps the point it zooms about where it is", () => {
    const at = { x: 0.25, y: 0.75 };
    const view = zoomAt(FIT, at, 2);
    expect(view).toEqual({ x: -0.25, y: -0.75, scale: 2 });
    // The drawing's point under `at` is still under it: (at - x) / scale.
    expect((at.x - view.x) / view.scale).toBeCloseTo(at.x);
    const further = zoomAt(view, at, 1.5);
    expect((at.y - further.y) / further.scale).toBeCloseTo(at.y);
  });

  it("comes back to fitted, whatever it was looking at", () => {
    const view = zoomAt(FIT, { x: 0.9, y: 0.1 }, 4);
    expect(zoomAt(view, { x: 0.2, y: 0.5 }, 1 / 4)).toEqual(FIT);
  });

  it("stays in bounds at the drawing's corners", () => {
    expect(zoomAt(FIT, { x: 1, y: 1 }, 2)).toEqual({ x: -1, y: -1, scale: 2 });
    expect(zoomAt(FIT, { x: 0, y: 0 }, 50)).toEqual({ x: 0, y: 0, scale: MAX_SCALE });
  });
});

describe("panBy", () => {
  it("moves a zoomed drawing, as far as its edges", () => {
    const view = { x: -0.5, y: -0.5, scale: 2 };
    expect(panBy(view, 0.25, -0.25)).toEqual({ x: -0.25, y: -0.75, scale: 2 });
    expect(panBy(view, 3, -3)).toEqual({ x: 0, y: -1, scale: 2 });
  });

  it("does not move a fitted drawing", () => {
    expect(panBy(FIT, 0.2, 0.2)).toEqual(FIT);
  });
});

describe("placeOf", () => {
  it("finds the place under a point on the page, zoomed or not", () => {
    const place = { left: 100, top: 50, width: 400, height: 200 };
    expect(placeOf(FIT, place, 200, 100)).toEqual({ x: 0.25, y: 0.25 });
    const view = { x: -0.5, y: -0.25, scale: 2 };
    // Drawn twice as big, moved left by half its place and up by a quarter.
    const shown = { left: -100, top: 0, width: 800, height: 400 };
    expect(placeOf(view, shown, 200, 100)).toEqual({ x: 0.25, y: 0.25 });
  });
});

describe("transformOf", () => {
  it("moves by fractions of the drawing, after scaling it", () => {
    expect(transformOf({ x: -0.5, y: -0.25, scale: 2 })).toBe("translate(-50%, -25%) scale(2)");
  });
});

describe("wheelFactor", () => {
  it("zooms in turning away and out turning back, by as much either way", () => {
    expect(wheelFactor(-100, 0, false)).toBeGreaterThan(1);
    expect(wheelFactor(100, 0, false) * wheelFactor(-100, 0, false)).toBeCloseTo(1);
  });

  it("counts lines and pages as pixels, and pinches more", () => {
    expect(wheelFactor(3, 1, false)).toBeCloseTo(wheelFactor(48, 0, false));
    expect(wheelFactor(1, 2, false)).toBeCloseTo(wheelFactor(400, 0, false));
    expect(wheelFactor(-10, 0, true)).toBeGreaterThan(wheelFactor(-10, 0, false));
  });
});

describe("bringInto", () => {
  it("leaves a view that shows the part alone, and the whole drawing always", () => {
    const at = { x: 0.1, y: 0.1 };
    expect(bringInto(FIT, at, at)).toEqual(FIT);
    const view = { x: 0, y: 0, scale: 2 };
    expect(bringInto(view, at, at)).toEqual(view);
  });

  it("moves a zoomed view just far enough to show the part clear of the edge", () => {
    const moved = bringInto({ x: 0, y: 0, scale: 2 }, { x: 0.7, y: 0.1 }, { x: 0.75, y: 0.1 });
    expect(moved.x).toBeCloseTo(-0.62);
    expect(moved.y).toBe(0);
    const back = bringInto({ x: -1, y: 0, scale: 2 }, { x: 0.2, y: 0.1 }, { x: 0.25, y: 0.1 });
    expect(back.x).toBeCloseTo(-0.28);
  });
});

describe("viewOnto", () => {
  const place = { width: 800, height: 800 };
  const drawing = { width: 4000, height: 1000 };

  it("fills the place with the part of the drawing asked for, in its middle", () => {
    // Fitted, the drawing is 800 by 200 across the place's middle.
    const view = viewOnto(place, drawing, { x: 1500, y: 0, width: 1000, height: 1000 }, 40);
    expect(view).toEqual({ x: -1.5, y: -1.5, scale: 4 });
  });

  it("goes no further in than it may", () => {
    const region = { x: 0, y: 0, width: 10, height: 10 };
    expect(viewOnto(place, drawing, region, 12).scale).toBe(12);
  });
});
