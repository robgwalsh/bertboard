/**
 * Where the Hardware panel is zoomed: the board, or a part of it. How the
 * panel moves between them is in `zoom-flight.ts`.
 */

import type { Chip } from "./xray-model";

/** A view the panel can zoom into. */
export type ZoomView =
  | { readonly kind: "cpu" }
  | { readonly kind: "ppu" }
  | { readonly kind: "cartridge"; readonly focus: "prg" | "chr" | "mapper" }
  | { readonly kind: "wram" }
  | { readonly kind: "vram" }
  | { readonly kind: "glue"; readonly focus: "decoder" | "latch" }
  | { readonly kind: "pad"; readonly port: 0 | 1 };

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
export function chipOf(view: ZoomView): Chip {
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
  }
}
