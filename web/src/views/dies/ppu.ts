/**
 * The 2C02 PPU as the Hardware panel draws it, on its die
 * (`ppu-floorplan.ts`): the register port, the scroll registers, the
 * background and sprite pipelines, OAM and palette RAM. The beam's
 * position at the selected cycle decides which of them are at work.
 *
 * - https://www.nesdev.org/wiki/PPU_registers
 * - https://www.nesdev.org/wiki/PPU_scrolling
 * - https://www.nesdev.org/wiki/PPU_rendering
 * - https://www.nesdev.org/wiki/PPU_OAM
 * - https://www.nesdev.org/wiki/PPU_palettes
 */

import type { PpuState } from "../../chip-state";
import type { FrameSnapshot } from "../../emulator";
import type { FrameTraffic } from "../../trace/traffic";
import { PPU_BLOCKS, PPU_PLAN, PPU_UNITS, ppuTone } from "./ppu-floorplan";
import { AccessKind } from "../../trace/events";
import {
  binary8,
  bit,
  bits,
  dollar,
  field,
  heatOf,
  row,
  yesNo,
  type CycleAt,
  type Die,
  type DieBlock,
  type RegisterGroup,
} from "./die";

export type PpuBlock =
  "port" | "scroll" | "background" | "evaluation" | "sprites" | "oam" | "palette" | "mux" | "video";

/** What the PPU does on a dot. */
export type BeamPhase = "visible" | "sprite-fetch" | "prefetch" | "idle" | "vblank" | "off";

export const VBLANK_LINE = 241;
export const PRE_RENDER_LINE = 261;

/** What the PPU is doing at `scanline`, `dot`, rendering or not. */
export function beamPhase(scanline: number, dot: number, rendering: boolean): BeamPhase {
  if (scanline >= VBLANK_LINE && scanline < PRE_RENDER_LINE) {
    return "vblank";
  }
  if (!rendering) {
    return "off";
  }
  if (scanline === 240) {
    return "idle";
  }
  if (dot >= 1 && dot <= 256) {
    return "visible";
  }
  if (dot >= 257 && dot <= 320) {
    return "sprite-fetch";
  }
  if (dot >= 321 && dot <= 336) {
    return "prefetch";
  }
  return "idle";
}

/** A sentence on what the PPU is doing in `phase`. */
export function phaseText(phase: BeamPhase, scanline: number): string {
  switch (phase) {
    case "visible":
      return scanline === PRE_RENDER_LINE
        ? "Pre-render line: fetching like a visible line, drawing nothing."
        : "Drawing: a pixel a dot, from the background shifters and the sprite units.";
    case "sprite-fetch":
      return "Fetching the next line's sprite patterns into the sprite units.";
    case "prefetch":
      return "Fetching the next line's first two tiles.";
    case "idle":
      return "Idle between fetches.";
    case "vblank":
      return "Vertical blank: nothing is drawn, and the CPU may change anything.";
    case "off":
      return "Rendering is off: the PPU draws the backdrop colour and fetches nothing.";
  }
}

/** The blocks a cycle used: by the beam's phase, and by the register the CPU reached. */
export function ppuBlocksUsed(cycle: CycleAt): Set<PpuBlock> {
  const used = new Set<PpuBlock>();
  const visibleLine = cycle.scanline < 240;
  switch (beamPhase(cycle.scanline, cycle.dot, cycle.rendering)) {
    case "visible":
      used.add("background");
      if (visibleLine) {
        used.add("sprites").add("mux").add("video");
        if (cycle.dot >= 65) {
          used.add("evaluation");
        }
      }
      break;
    case "sprite-fetch":
      used.add("sprites");
      break;
    case "prefetch":
      used.add("background");
      break;
    default:
      break;
  }
  if (cycle.kind === AccessKind.OamWrite) {
    used.add("port").add("oam");
  } else if (
    cycle.addr >= 0x2000 &&
    cycle.addr < 0x4000 &&
    (cycle.kind === AccessKind.Read || cycle.kind === AccessKind.Write)
  ) {
    used.add("port");
    switch (cycle.addr & 7) {
      case 0:
      case 5:
      case 6:
        used.add("scroll");
        break;
      case 3:
      case 4:
        used.add("oam");
        break;
      case 7:
        used.add("scroll");
        break;
      default:
        break;
    }
  }
  return used;
}

/** The parts of a `v` or `t` value: `yyy NN YYYYY XXXXX`. */
export interface Loopy {
  readonly fineY: number;
  readonly nametable: number;
  readonly coarseY: number;
  readonly coarseX: number;
}

export function loopy(value: number): Loopy {
  return {
    fineY: bits(value, 14, 12),
    nametable: bits(value, 11, 10),
    coarseY: bits(value, 9, 5),
    coarseX: bits(value, 4, 0),
  };
}

/** The scroll `t` and `x` describe: the top left pixel of the picture in the 512 × 480 plane. */
export function scrollOrigin(t: number, fineX: number): { readonly x: number; readonly y: number } {
  const parts = loopy(t);
  return {
    x: (parts.nametable & 1) * 256 + parts.coarseX * 8 + fineX,
    y: (parts.nametable >> 1) * 240 + parts.coarseY * 8 + parts.fineY,
  };
}

function loopyFields(value: number): ReturnType<typeof field>[] {
  const parts = loopy(value);
  return [
    field("14–12", "Fine Y", `row ${String(parts.fineY)} of the tile`),
    field("11–10", "Nametable", dollar(0x2000 + parts.nametable * 0x400, 4)),
    field("9–5", "Coarse Y", `tile row ${String(parts.coarseY)}`),
    field("4–0", "Coarse X", `tile column ${String(parts.coarseX)}`),
  ];
}

/** The registers of the PPU's blocks that hold any. */
export function ppuGroups(ppu: PpuState): Record<"port" | "scroll", RegisterGroup> {
  const { control, mask, status } = ppu;
  return {
    port: {
      title: "Registers",
      rows: [
        row("$2000", "PPUCTRL", `${dollar(control, 2)} ${binary8(control)}`, [
          field("7", "NMI", bit(control, 7) ? "on: NMI at vertical blank" : "off"),
          field("6", "EXT", bit(control, 6) ? "output" : "input (unused on the NES)"),
          field("5", "Sprite size", bit(control, 5) ? "8 × 16" : "8 × 8"),
          field("4", "Background tiles", bit(control, 4) ? "$1000" : "$0000"),
          field("3", "Sprite tiles", bit(control, 3) ? "$1000" : "$0000"),
          field("2", "$2007 step", bit(control, 2) ? "32: down a row" : "1: across"),
          field("1–0", "Nametable", dollar(0x2000 + bits(control, 1, 0) * 0x400, 4)),
        ]),
        row("$2001", "PPUMASK", `${dollar(mask, 2)} ${binary8(mask)}`, [
          field(
            "7–5",
            "Emphasis",
            ["blue", "green", "red"].filter((_, i) => bit(mask, 7 - i)).join(", ") || "none",
          ),
          field("4", "Sprites", bit(mask, 4) ? "shown" : "hidden"),
          field("3", "Background", bit(mask, 3) ? "shown" : "hidden"),
          field("2", "Sprites, left 8", bit(mask, 2) ? "shown" : "hidden"),
          field("1", "Background, left 8", bit(mask, 1) ? "shown" : "hidden"),
          field("0", "Greyscale", yesNo(bit(mask, 0))),
        ]),
        row(
          "$2002",
          "PPUSTATUS",
          `${dollar(status, 2)} ${binary8(status)}`,
          [
            field("7", "Vertical blank", bit(status, 7) ? "started, not read since" : "no"),
            field("6", "Sprite 0 hit", yesNo(bit(status, 6))),
            field("5", "Sprite overflow", yesNo(bit(status, 5))),
          ],
          "reading clears bit 7 and the write toggle",
        ),
        row(
          "$2003",
          "OAMADDR",
          dollar(ppu.oamAddress, 2),
          [],
          `sprite ${String(ppu.oamAddress >> 2)}, byte ${String(ppu.oamAddress & 3)}`,
        ),
        row(
          "$2004",
          "OAMDATA",
          dollar(ppu.oam[ppu.oamAddress] ?? 0, 2),
          [],
          "the OAM byte at OAMADDR",
        ),
        row(
          "$2007",
          "PPUDATA",
          dollar(ppu.readBuffer, 2),
          [],
          "reads return the buffer, then refill it from v",
        ),
      ],
    },
    scroll: {
      title: "Scroll registers",
      rows: [
        row(undefined, "v", dollar(ppu.v, 4), loopyFields(ppu.v), "the current address"),
        row(undefined, "t", dollar(ppu.t, 4), loopyFields(ppu.t), "the scroll the CPU wrote"),
        row(
          undefined,
          "x",
          String(ppu.fineX),
          [],
          "fine X: which of the 8 pixels in a tile comes first",
        ),
        row(
          undefined,
          "w",
          ppu.secondWrite ? "1" : "0",
          [],
          ppu.secondWrite
            ? "the next $2005/$2006 write is the second"
            : "the next $2005/$2006 write is the first",
        ),
      ],
    },
  };
}

/** A sprite of OAM: where it is on the picture, and how it is drawn there. */
export interface Sprite {
  readonly index: number;
  readonly x: number;
  /** One less than its top line. */
  readonly y: number;
  /** Whether it is parked below the picture, which is how games hide one. */
  readonly hidden: boolean;
  /** Its tile number, as OAM holds it: for 8 × 16 sprites, bit 0 picks the pattern table. */
  readonly tile: number;
  /** Which of the four sprite palettes it is drawn in. */
  readonly palette: number;
  /** Whether the background's opaque pixels are drawn over it. */
  readonly behind: boolean;
  /** Whether it is mirrored left to right. */
  readonly flipX: boolean;
  /** Whether it is turned upside down: for 8 × 16 sprites, both tiles, swapping them. */
  readonly flipY: boolean;
}

/** OAM's 64 sprites: each four bytes, Y, tile, attributes and X. */
export function sprites(oam: Uint8Array): Sprite[] {
  return Array.from({ length: 64 }, (_, index) => {
    const y = oam[index * 4] ?? 0;
    const attributes = oam[index * 4 + 2] ?? 0;
    return {
      index,
      x: oam[index * 4 + 3] ?? 0,
      y,
      hidden: y >= 0xef,
      tile: oam[index * 4 + 1] ?? 0,
      palette: bits(attributes, 1, 0),
      behind: bit(attributes, 5),
      flipX: bit(attributes, 6),
      flipY: bit(attributes, 7),
    };
  });
}

/** What OAM says of `sprite`, in words. */
export function spriteText(sprite: Sprite): string {
  const how = [
    `tile ${dollar(sprite.tile, 2)}`,
    `palette ${String(sprite.palette)}`,
    sprite.flipX && "mirrored",
    sprite.flipY && "upside down",
    sprite.behind && "behind the background",
  ].filter((part) => part !== false);
  const where = sprite.hidden
    ? "parked below the picture"
    : `at ${String(sprite.x)}, ${String(sprite.y + 1)}`;
  return `Sprite ${String(sprite.index)}, ${where}: ${how.join(", ")}.`;
}

/** What the PPU view needs. */
export interface PpuInput {
  readonly snapshot: FrameSnapshot;
  readonly traffic: FrameTraffic;
  readonly cycle: CycleAt | undefined;
  readonly ppu: PpuState;
}

/** The PPU as its die. */
export function ppuDie({ snapshot, traffic, cycle, ppu }: PpuInput): Die<PpuBlock> {
  const used = cycle === undefined ? new Set<PpuBlock>() : ppuBlocksUsed(cycle);
  const { video } = snapshot;
  const counts: Record<PpuBlock, number> = {
    port: traffic.ppuReads + traffic.ppuWrites + traffic.oamDmaBytes,
    scroll: traffic.ppuReads + traffic.ppuWrites,
    background: video.nametableReads + video.attributeReads + video.patternReads,
    evaluation: traffic.rendering ? 240 * 64 : 0,
    sprites: traffic.rendering ? 240 * 8 : 0,
    oam: traffic.oamDmaBytes,
    palette: traffic.rendering ? 256 * 240 : 0,
    mux: traffic.rendering ? 256 * 240 : 0,
    video: traffic.rendering ? 256 * 240 : 0,
  };
  const scroll = scrollOrigin(ppu.t, ppu.fineX);
  const shown = sprites(ppu.oam).filter((sprite) => !sprite.hidden).length;
  const block = (
    id: PpuBlock,
    title: string,
    lines: readonly string[],
    info: DieBlock["info"],
  ): DieBlock<PpuBlock> => ({
    id,
    ...PPU_UNITS[id],
    tone: ppuTone(id),
    title,
    lines,
    lit: used.has(id),
    heat: heatOf(counts[id]),
    info,
  });
  return {
    width: PPU_PLAN.width,
    height: PPU_PLAN.height,
    // In the plan's order, which is how a reader goes through the die.
    blocks: [
      block(
        "port",
        "Registers",
        [`CTRL ${dollar(ppu.control, 2)}`, `MASK ${dollar(ppu.mask, 2)}`],
        {
          name: "Register port",
          part: "$2000–$2007",
          paragraphs: [
            "The CPU's only way in: eight registers to set up the PPU, check its status, and read and write its memory a byte at a time.",
          ],
          facts: [{ label: "Repeated", value: "every 8 bytes to $3FFF" }],
        },
      ),
      block(
        "scroll",
        "Scroll v t x w",
        [
          `v ${dollar(ppu.v, 4)} t ${dollar(ppu.t, 4)}`,
          `scroll ${String(scroll.x)}, ${String(scroll.y)}`,
        ],
        {
          name: "Scroll registers",
          part: "v, t, x and w",
          paragraphs: [
            "v is the address the PPU reads tiles from as it draws, moving across and down the nametables. t holds the scroll the CPU wrote, copied into v at the start of each line and frame.",
          ],
          facts: [{ label: "Width", value: "15 bits each, x 3 bits" }],
        },
      ),
      block(
        "background",
        "Background pipeline",
        [`tiles at ${bit(ppu.control, 4) ? "$1000" : "$0000"}`],
        {
          name: "Background pipeline",
          part: "fetch logic and shift registers",
          paragraphs: [
            "Fetches each tile's nametable entry, attribute and pattern bytes over 8 dots, then shifts them out a pixel a dot, fine X picking the starting bit.",
          ],
          facts: [{ label: "Fetches", value: "4 bytes every 8 dots" }],
        },
      ),
      block("evaluation", "Sprite evaluation", [`${String(shown)} sprites on screen`], {
        name: "Sprite evaluation",
        part: "secondary OAM, 32 bytes",
        paragraphs: [
          "While a line is drawn, scans OAM for up to eight sprites that cover the next line. A ninth is reported, badly: the overflow check has a bug that makes it unreliable.",
        ],
        facts: [{ label: "Limit", value: "8 sprites a line" }],
      }),
      block("sprites", "Sprite units ×8", [`${String(ppu.lineSprites.length)} on this line`], {
        name: "Sprite units",
        part: "8 shift registers, latches and X counters",
        paragraphs: [
          "Each holds one sprite's row for the line. Its counter waits for the sprite's X, then the unit shifts out its pixels; the lowest-numbered sprite with an opaque pixel wins.",
        ],
        facts: [],
      }),
      block("oam", "OAM", ["256 bytes", "64 sprites"], {
        name: "Object attribute memory",
        part: "256 bytes inside the PPU",
        paragraphs: [
          "The sprite list: for each of 64 sprites its Y, tile, attributes (palette, priority, flips) and X. Games fill it by sprite DMA each frame, as it is not reliable to leave it.",
        ],
        facts: [{ label: "Entry", value: "Y, tile, attributes, X" }],
      }),
      block("palette", "Palette RAM", ["32 bytes", "8 palettes"], {
        name: "Palette RAM",
        part: "32 bytes inside the PPU",
        paragraphs: [
          "Four background and four sprite palettes of three colours each, plus the backdrop. Each entry is an index into the PPU's 64 colours.",
        ],
        facts: [{ label: "Address", value: "$3F00–$3F1F" }],
      }),
      block("mux", "Priority multiplexer", [], {
        name: "Priority multiplexer",
        part: "where the layers meet",
        paragraphs: [
          "Chooses each pixel between the background and the front sprite, by their opacity and the sprite's priority bit, and spots sprite 0 hitting the background.",
        ],
        facts: [],
      }),
      block("video", "Video out", [`line ${String(ppu.scanline)}`, `dot ${String(ppu.dot)}`], {
        name: "Video output",
        part: "colour generator and DAC",
        paragraphs: [
          "Looks each pixel's colour index up as a hue and brightness and makes the composite video signal the TV draws, 341 dots a line, 262 lines a frame.",
        ],
        facts: [{ label: "Picture", value: "256 × 240" }],
      }),
    ].sort((a, b) => PPU_BLOCKS.indexOf(a.id) - PPU_BLOCKS.indexOf(b.id)),
  };
}
