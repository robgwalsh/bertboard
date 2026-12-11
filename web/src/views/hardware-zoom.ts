/**
 * Where the Hardware panel is zoomed: the board, a part of it, or a part
 * inside a part (the APU inside the CPU). Opening a part on the board grows
 * its view out of the part's own rectangle, Powers of Ten style.
 */

import type { ApuBlock } from "./dies/apu";
import type { Box } from "./dies/die";
import type { Chip } from "./xray-model";

/** A view the panel can zoom into. */
export type ZoomView =
  | { readonly kind: "cpu" }
  | { readonly kind: "apu"; readonly focus: ApuBlock }
  | { readonly kind: "ppu" }
  | { readonly kind: "cartridge"; readonly focus: "prg" | "chr" | "mapper" }
  | { readonly kind: "wram" }
  | { readonly kind: "vram" }
  | { readonly kind: "glue"; readonly focus: "decoder" | "latch" }
  | { readonly kind: "pad"; readonly port: 0 | 1 };

/** The views open, outermost first; empty for the board. */
export type ZoomPath = readonly ZoomView[];

/** The view opening `chip` on the board shows. */
export function viewOf(chip: Chip): ZoomView {
  switch (chip) {
    case "cpu":
      return { kind: "cpu" };
    case "ppu":
      return { kind: "ppu" };
    case "prg":
    case "chr":
    case "mapper":
      return { kind: "cartridge", focus: chip };
    case "wram":
      return { kind: "wram" };
    case "vram":
      return { kind: "vram" };
    case "decoder":
    case "latch":
      return { kind: "glue", focus: chip };
    case "pad1":
      return { kind: "pad", port: 0 };
    case "pad2":
      return { kind: "pad", port: 1 };
  }
}

/** The view's name in the breadcrumb. */
export function viewName(view: ZoomView): string {
  switch (view.kind) {
    case "cpu":
      return "CPU";
    case "apu":
      return "APU";
    case "ppu":
      return "PPU";
    case "cartridge":
      return "Cartridge";
    case "wram":
      return "Work RAM";
    case "vram":
      return "Video RAM";
    case "glue":
      return "Glue logic";
    case "pad":
      return `Controller ${String(view.port + 1)}`;
  }
}

/** The part on the board a view belongs to, to give focus back to when it closes. */
export function chipOf(view: ZoomView): Chip | undefined {
  switch (view.kind) {
    case "cpu":
    case "ppu":
    case "wram":
    case "vram":
      return view.kind;
    case "cartridge":
    case "glue":
      return view.focus;
    case "pad":
      return view.port === 0 ? "pad1" : "pad2";
    case "apu":
      return undefined;
  }
}

/**
 * Where a view starts its zoom: `from`, a rectangle in a drawing `width` ×
 * `height`, as fractions of the drawing, so a view filling the whole panel
 * can start scaled down onto it.
 */
export interface ZoomStart {
  readonly x: number;
  readonly y: number;
  readonly scaleX: number;
  readonly scaleY: number;
}

export function zoomStart(from: Box, width: number, height: number): ZoomStart {
  return {
    x: from.x / width,
    y: from.y / height,
    scaleX: from.width / width,
    scaleY: from.height / height,
  };
}
