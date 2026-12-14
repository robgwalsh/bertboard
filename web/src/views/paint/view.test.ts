import { describe, expect, it } from "vitest";
import { MAX_ZOOM, bounded, fitted, pannedBy, pixelAt, zoomLabel, zoomedAt } from "./view";

const place = { width: 800, height: 400 };
const picture = { width: 4000, height: 3000 };

describe("the paint tool's view", () => {
  it("fits the whole picture, centred", () => {
    const view = fitted(place, picture);
    expect(view.scale).toBeCloseTo(400 / 3000);
    expect(view.y).toBeCloseTo(0);
    expect(pixelAt(view, 400, 200)).toEqual({ x: 2000, y: 1500 });
    expect(view.x, "room either side").toBeLessThan(0);
  });

  it("zooms about a point, which stays under the pointer", () => {
    const view = fitted(place, picture);
    const at = { x: 500, y: 100 };
    const under = pixelAt(view, at.x, at.y);
    const closer = zoomedAt(view, place, picture, at, 30);
    expect(closer.scale).toBeCloseTo(view.scale * 30);
    expect(pixelAt(closer, at.x, at.y)).toEqual(under);
  });

  it("zooms no further out than fitted, nor further in than its limit", () => {
    const view = fitted(place, picture);
    expect(zoomedAt(view, place, picture, { x: 0, y: 0 }, 0.01)).toEqual(view);
    expect(zoomedAt(view, place, picture, { x: 0, y: 0 }, 1e6).scale).toBe(MAX_ZOOM);
  });

  it("pans with the drag, and never past the picture's edges", () => {
    const close = zoomedAt(fitted(place, picture), place, picture, { x: 400, y: 200 }, 15);
    const moved = pannedBy(close, place, picture, -40, 20);
    expect(moved.x).toBeCloseTo(close.x + 40 / close.scale);
    expect(moved.y).toBeCloseTo(close.y - 20 / close.scale);
    const far = pannedBy(close, place, picture, 1e7, -1e7);
    expect(far.x).toBe(0);
    expect(far.y).toBeCloseTo(picture.height - place.height / close.scale);
  });

  it("keeps a view in bounds when its place changes size", () => {
    const close = { scale: 2, x: 3900, y: 2900 };
    expect(bounded(close, place, picture)).toEqual({ scale: 2, x: 3600, y: 2800 });
    expect(bounded(close, { width: 16000, height: 9000 }, picture).scale).toBe(3);
  });

  it("names its zoom as screen pixels to a pixel", () => {
    expect(zoomLabel({ scale: 8, x: 0, y: 0 })).toBe("800%");
    expect(zoomLabel({ scale: 0.133, x: 0, y: 0 })).toBe("13%");
  });
});
