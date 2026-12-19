import { describe, expect, it } from "vitest";
import { AccessKind } from "../../trace/events";
import type { CycleAt } from "./die";
import { beamPhase, loopy, ppuBlocksUsed, scrollOrigin, spriteText, sprites } from "./ppu";

function at(scanline: number, dot: number, kind: number = AccessKind.Read, addr = 0x8000): CycleAt {
  return { index: 0, kind, addr, data: 0, scanline, dot, rendering: true, instruction: undefined };
}

describe("the PPU", () => {
  it("knows what the beam is doing", () => {
    expect(beamPhase(10, 100, true)).toBe("visible");
    expect(beamPhase(10, 300, true)).toBe("sprite-fetch");
    expect(beamPhase(10, 330, true)).toBe("prefetch");
    expect(beamPhase(10, 338, true)).toBe("idle");
    expect(beamPhase(240, 100, true)).toBe("idle");
    expect(beamPhase(250, 100, true)).toBe("vblank");
    expect(beamPhase(10, 100, false)).toBe("off");
    expect(beamPhase(261, 100, true)).toBe("visible");
  });

  it("lights what the beam and the CPU used", () => {
    expect([...ppuBlocksUsed(at(10, 100))].sort()).toEqual([
      "background",
      "evaluation",
      "mux",
      "sprites",
      "video",
    ]);
    expect([...ppuBlocksUsed(at(250, 1, AccessKind.Write, 0x2005))].sort()).toEqual([
      "port",
      "scroll",
    ]);
    expect([...ppuBlocksUsed(at(250, 1, AccessKind.Write, 0x3ffc))].sort()).toEqual([
      "oam",
      "port",
    ]);
    expect([...ppuBlocksUsed(at(250, 1, AccessKind.OamWrite, 0x2004))].sort()).toEqual([
      "oam",
      "port",
    ]);
  });

  it("splits v and t into the scroll's parts", () => {
    // The worked example on NESdev's PPU scrolling page.
    const t = 0b110_11_01011_01111;
    expect(loopy(t)).toEqual({ fineY: 6, nametable: 3, coarseY: 11, coarseX: 15 });
    expect(scrollOrigin(t, 5)).toEqual({ x: 256 + 15 * 8 + 5, y: 240 + 11 * 8 + 6 });
  });

  it("decodes OAM, and sees the sprites parked below the picture", () => {
    const oam = new Uint8Array(256).fill(0xff);
    oam.set([0x20, 0x41, 0b1110_0010, 0x80], 4);
    const [first, second] = sprites(oam);
    expect(first?.hidden).toBe(true);
    expect(second).toEqual({
      index: 1,
      x: 0x80,
      y: 0x20,
      hidden: false,
      tile: 0x41,
      palette: 2,
      behind: true,
      flipX: true,
      flipY: true,
    });
    expect(second && spriteText(second)).toBe(
      "Sprite 1, at 128, 33: tile $41, palette 2, mirrored, upside down, behind the background.",
    );
    expect(first && spriteText(first)).toBe(
      "Sprite 0, parked below the picture: tile $FF, palette 3, mirrored, upside down, behind the background.",
    );
  });
});
