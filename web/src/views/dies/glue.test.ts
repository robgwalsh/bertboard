import { describe, expect, it } from "vitest";
import { DECODE_RANGES, busDot, decodeRow } from "./glue";

describe("the glue logic", () => {
  it("decodes the top address lines to the part that answers", () => {
    const answers = (addr: number) => DECODE_RANGES[decodeRow(addr)]?.answers;
    expect(answers(0x07ff)).toBe("work RAM");
    expect(answers(0x2007)).toBe("the PPU's registers");
    expect(answers(0x4016)).toMatch(/^the 2A03's own registers/);
    expect(answers(0x6000)).toMatch(/^the cartridge/);
    expect(DECODE_RANGES[decodeRow(0xfffc)]?.signal).toBe("/ROMSEL");
  });

  it("follows the PPU's fetches two dots each, the first latching the address", () => {
    expect(busDot(0, 1, true)).toMatchObject({ fetch: 0, latching: true });
    expect(busDot(0, 2, true)).toMatchObject({ fetch: 0, latching: false });
    expect(busDot(0, 3, true)).toMatchObject({ fetch: 1, latching: true });
    expect(busDot(0, 8, true)).toMatchObject({ fetch: 3, latching: false });
    expect(busDot(0, 9, true)).toMatchObject({ fetch: 0, latching: true });
  });

  it("sees the sprite fetches' unused nametable reads, and quiet lines", () => {
    expect(busDot(0, 257, true).fetch).toBe(0);
    expect(busDot(0, 261, true).fetch).toBe(2);
    expect(busDot(0, 337, true).fetch).toBe(0);
    expect(busDot(250, 10, true).fetch).toBeUndefined();
    expect(busDot(10, 10, false).fetch).toBeUndefined();
  });
});
