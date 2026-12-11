import { describe, expect, it } from "vitest";
import { AccessKind, NOT_ROM, type EventColumns } from "./events";
import { NO_VIDEO_TRAFFIC, frameTraffic } from "./traffic";

function events(rows: readonly (readonly [number, number])[], rendering = false): EventColumns {
  const count = rows.length;
  return {
    count,
    cycles: BigUint64Array.from(rows.map((_, i) => BigInt(i))),
    scanlines: new Uint16Array(count),
    dots: new Uint16Array(count),
    rendering: new Uint8Array(count).fill(rendering ? 1 : 0),
    addrs: Uint16Array.from(rows.map(([addr]) => addr)),
    data: new Uint8Array(count),
    kinds: Uint8Array.from(rows.map(([, kind]) => kind)),
    romOffsets: new Uint32Array(rows.length).fill(NOT_ROM),
  };
}

describe("frameTraffic", () => {
  it("sorts each cycle by where its byte went", () => {
    const traffic = frameTraffic(
      events([
        [0x8000, AccessKind.OpcodeFetch],
        [0x8001, AccessKind.Read],
        [0x0010, AccessKind.Read],
        [0x0300, AccessKind.Write],
        [0x2002, AccessKind.Read],
        [0x2007, AccessKind.Write],
        [0x4016, AccessKind.Write],
        [0x4016, AccessKind.Read],
        [0x4017, AccessKind.Read],
        [0x4017, AccessKind.Write],
        [0x4000, AccessKind.Write],
        [0x4015, AccessKind.Read],
        [0xfffa, AccessKind.Read],
        [0x5000, AccessKind.Read],
      ]),
      NO_VIDEO_TRAFFIC,
    );
    expect(traffic).toMatchObject({
      // $5000 is on the cartridge connector too, though NROM leaves it open.
      prgReads: 4,
      wramReads: 1,
      wramWrites: 1,
      ppuReads: 1,
      ppuWrites: 1,
      controllerAccesses: 3,
      apuAccesses: 3,
      nmis: 1,
      rendering: false,
    });
  });

  it("counts sprite DMA by the bytes it copies, and sample DMA by the bytes it fetches", () => {
    const traffic = frameTraffic(
      events(
        [
          [0x4014, AccessKind.Write],
          [0x8003, AccessKind.OamHalted],
          [0x0200, AccessKind.OamRead],
          [0x2004, AccessKind.OamWrite],
          [0x8003, AccessKind.DmcHalted],
          [0xc000, AccessKind.DmcRead],
        ],
        true,
      ),
      { patternReads: 5, nametableReads: 6, attributeReads: 7, writes: 8 },
    );
    expect(traffic).toMatchObject({
      wramReads: 1,
      oamDmaBytes: 1,
      ppuWrites: 0,
      dmcBytes: 1,
      prgReads: 0,
      rendering: true,
      video: { patternReads: 5, writes: 8 },
    });
  });
});
