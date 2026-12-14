import { describe, expect, it } from "vitest";
import { Change } from "./history";
import type { Picture } from "./picture";
import { flood, segment, sizeWithin, snapped, squareAt, stamp } from "./strokes";

/** A picture from rows of digits, each a palette index. */
function drawn(...rows: string[]): Picture {
  return {
    width: rows[0]?.length ?? 0,
    height: rows.length,
    pixels: Uint8Array.from(rows.join(""), Number),
  };
}

/** The picture as rows of digits. */
function rowsOf(picture: Picture): string[] {
  const text = Array.from(picture.pixels, String).join("");
  return Array.from({ length: picture.height }, (_, y) =>
    text.slice(y * picture.width, (y + 1) * picture.width),
  );
}

describe("the brush", () => {
  it("presses a square of its size about the pixel", () => {
    expect(squareAt({ x: 5, y: 5 }, 1)).toEqual({ x: 5, y: 5, width: 1, height: 1 });
    expect(squareAt({ x: 5, y: 5 }, 3)).toEqual({ x: 4, y: 4, width: 3, height: 3 });
    expect(squareAt({ x: 5, y: 5 }, 4)).toEqual({ x: 3, y: 3, width: 4, height: 4 });
    const picture = drawn("11111", "11111", "11111", "11111", "11111");
    const change = new Change(2);
    expect(stamp(picture, change, { x: 2, y: 2 }, 3)).toEqual({ x: 1, y: 1, width: 3, height: 3 });
    expect(rowsOf(picture)).toEqual(["11111", "12221", "12221", "12221", "11111"]);
    expect(change.length).toBe(9);
  });

  it("paints only what is inside the picture, and never where nothing is traced", () => {
    const picture = drawn("0011", "0011");
    const change = new Change(3);
    expect(stamp(picture, change, { x: 0, y: 0 }, 5)).toEqual({ x: 0, y: 0, width: 3, height: 2 });
    expect(rowsOf(picture)).toEqual(["0031", "0031"]);
    expect(stamp(picture, change, { x: 40, y: 40 }, 3)).toBeUndefined();
  });

  it("records a pixel once however often it is painted", () => {
    const picture = drawn("1111");
    const change = new Change(2);
    stamp(picture, change, { x: 1, y: 0 }, 3);
    stamp(picture, change, { x: 2, y: 0 }, 3);
    expect(change.length).toBe(4);
    change.revert(picture);
    expect(rowsOf(picture)).toEqual(["1111"]);
  });

  it("keeps a thickness whole and within its limits", () => {
    expect([0, 2.4, 64, 900].map(sizeWithin)).toEqual([1, 2, 64, 64]);
  });
});

describe("the line", () => {
  it("joins its ends without a gap", () => {
    const picture = drawn("111111", "111111", "111111");
    const rect = segment(picture, new Change(2), { x: 0, y: 0 }, { x: 5, y: 2 }, 1);
    expect(rowsOf(picture)).toEqual(["221111", "112211", "111122"]);
    expect(rect).toEqual({ x: 0, y: 0, width: 6, height: 3 });
  });

  it("is as thick as the brush", () => {
    const picture = drawn("11111", "11111", "11111", "11111");
    segment(picture, new Change(2), { x: 1, y: 1 }, { x: 3, y: 1 }, 2);
    expect(rowsOf(picture)).toEqual(["22221", "22221", "11111", "11111"]);
  });

  it("runs from either end, and paints one press where they are the same", () => {
    const picture = drawn("1111", "1111", "1111", "1111");
    segment(picture, new Change(2), { x: 3, y: 3 }, { x: 0, y: 0 }, 1);
    expect(rowsOf(picture)).toEqual(["2111", "1211", "1121", "1112"]);
    segment(picture, new Change(3), { x: 3, y: 0 }, { x: 3, y: 0 }, 1);
    expect(rowsOf(picture)[0]).toBe("2113");
  });

  it("snaps its end to the nearest of 0°, 45° and 90°", () => {
    const from = { x: 10, y: 10 };
    expect(snapped(from, { x: 30, y: 13 })).toEqual({ x: 30, y: 10 });
    expect(snapped(from, { x: -4, y: 8 })).toEqual({ x: -4, y: 10 });
    expect(snapped(from, { x: 12, y: 40 })).toEqual({ x: 10, y: 40 });
    expect(snapped(from, { x: 9, y: -7 })).toEqual({ x: 10, y: -7 });
    expect(snapped(from, { x: 20, y: 18 })).toEqual({ x: 19, y: 19 });
    expect(snapped(from, { x: 2, y: 20 })).toEqual({ x: 1, y: 19 });
    expect(snapped(from, { x: 0, y: 2 })).toEqual({ x: 1, y: 1 });
    expect(snapped(from, { x: 21, y: -1 })).toEqual({ x: 21, y: -1 });
    expect(snapped(from, from)).toEqual(from);
  });
});

describe("the fill", () => {
  it("fills the area the pixel is in, out to other colours, not across corners", () => {
    const picture = drawn("11211", "11211", "22122", "11211");
    const change = new Change(3);
    expect(flood(picture, change, { x: 0, y: 0 })).toEqual({ x: 0, y: 0, width: 2, height: 2 });
    expect(rowsOf(picture)).toEqual(["33211", "33211", "22122", "11211"]);
    expect(change.length).toBe(4);
  });

  it("goes round what is in its way", () => {
    const picture = drawn("11111", "12221", "12121", "12221", "11111");
    flood(picture, new Change(3), { x: 0, y: 2 });
    expect(rowsOf(picture)).toEqual(["33333", "32223", "32123", "32223", "33333"]);
  });

  it("stops where nothing is traced, and fills nothing there or outside the picture", () => {
    const picture = drawn("1101", "1101");
    expect(flood(picture, new Change(2), { x: 2, y: 0 })).toBeUndefined();
    expect(flood(picture, new Change(2), { x: 9, y: 0 })).toBeUndefined();
    flood(picture, new Change(2), { x: 0, y: 1 });
    expect(rowsOf(picture)).toEqual(["2201", "2201"]);
  });

  it("changes nothing where the area is already the colour", () => {
    const picture = drawn("2222");
    const change = new Change(2);
    expect(flood(picture, change, { x: 1, y: 0 })).toBeUndefined();
    expect(change.length).toBe(0);
  });

  it("is undone whole", () => {
    const picture = drawn("11211", "11211");
    const change = new Change(3);
    flood(picture, change, { x: 4, y: 1 });
    change.revert(picture);
    expect(rowsOf(picture)).toEqual(["11211", "11211"]);
  });
});
