import { describe, expect, it } from "vitest";
import { movedPixel, pictureWidthFor, pixelAt } from "./screen-size";

describe("pictureWidthFor", () => {
  it("keeps the picture's shape", () => {
    expect(pictureWidthFor(240)).toBe(256);
    expect(pictureWidthFor(720)).toBe(768);
  });

  it("rounds down, so the picture fits the height", () => {
    expect(pictureWidthFor(100)).toBe(106);
  });

  it("has no width without height", () => {
    expect(pictureWidthFor(0)).toBe(0);
    expect(pictureWidthFor(-5)).toBe(0);
  });
});

describe("pixelAt", () => {
  it("finds the picture's pixel under a point, however large it is drawn", () => {
    expect(pixelAt({ x: 0, y: 0 }, 512, 480)).toEqual({ x: 0, y: 0 });
    expect(pixelAt({ x: 257, y: 241 }, 512, 480)).toEqual({ x: 128, y: 120 });
    expect(pixelAt({ x: 511.9, y: 479.9 }, 512, 480)).toEqual({ x: 255, y: 239 });
  });

  it("keeps to the picture at its edges, and when it has no size", () => {
    expect(pixelAt({ x: -3, y: 600 }, 512, 480)).toEqual({ x: 0, y: 239 });
    expect(pixelAt({ x: 10, y: 10 }, 0, 0)).toEqual({ x: 0, y: 0 });
  });
});

describe("movedPixel", () => {
  it("moves by a pixel, or a tile with Shift, within the picture", () => {
    expect(movedPixel({ x: 10, y: 10 }, "ArrowRight", false)).toEqual({ x: 11, y: 10 });
    expect(movedPixel({ x: 10, y: 10 }, "ArrowUp", true)).toEqual({ x: 10, y: 2 });
    expect(movedPixel({ x: 3, y: 236 }, "ArrowLeft", true)).toEqual({ x: 0, y: 236 });
    expect(movedPixel({ x: 3, y: 236 }, "ArrowDown", true)).toEqual({ x: 3, y: 239 });
  });

  it("ignores other keys", () => {
    expect(movedPixel({ x: 10, y: 10 }, "Enter", false)).toBeUndefined();
  });
});
