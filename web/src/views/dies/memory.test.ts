import { describe, expect, it } from "vitest";
import { frameOf } from "../../test/chips";
import { AccessKind } from "../../trace/events";
import { hexRows, pageOf, pageStart, ramUse, spritePage } from "./memory";

describe("work RAM", () => {
  it("counts each byte's reads and writes through every mirror", () => {
    const use = ramUse(
      frameOf([
        { addr: 0x0012, kind: AccessKind.Read },
        { addr: 0x0812, kind: AccessKind.Read },
        { addr: 0x1812, kind: AccessKind.Write },
        { addr: 0x2002, kind: AccessKind.Read },
        { addr: 0x0300, kind: AccessKind.OamRead },
      ]),
    );
    expect([use.reads[0x12], use.writes[0x12], use.reads[0x300]]).toEqual([2, 1, 1]);
  });

  it("finds the page sprite DMA copied", () => {
    expect(spritePage(frameOf([{ addr: 0x4014, data: 2, kind: AccessKind.Write }]))).toBe(2);
    expect(spritePage(frameOf([{ addr: 0x4014, data: 0x70, kind: AccessKind.Write }]))).toBe(
      undefined,
    );
    expect(spritePage(frameOf([]))).toBeUndefined();
  });

  it("finds each byte's page", () => {
    expect(pageOf(0x0034)).toBe("page0");
    expect(pageOf(0x01fd)).toBe("page1");
    expect(pageOf(0x07ff)).toBe("page7");
    expect(pageStart("page3")).toBe(0x300);
  });

  it("dumps a region 16 bytes a row", () => {
    const ram = Uint8Array.from({ length: 0x800 }, (_, index) => index & 0xff);
    const rows = hexRows(ram, 0x100, 32);
    expect(rows.map((row) => row.address)).toEqual([0x100, 0x110]);
    expect(rows[1]?.bytes[0]).toBe(0x10);
  });
});
