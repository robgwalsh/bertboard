/**
 * A cartridge board laid out for drawing, from the Board Library's
 * description of it: the board and its edge connector, each part in its
 * place, the buses' traces, and the console signals its banking chip taps.
 *
 * Parts go in fixed zones, so every board reads the same way: program ROM
 * on the left (the CPU's side), character memory on the right (the PPU's),
 * the banking chips between them, and RAM, battery, sound and lockout chips
 * along the edge away from the connector. The Board Library draws the
 * connector along the bottom; the mainboard, where the cartridge hangs from
 * its slot, along the top. The connector's fingers are the CPU's on the left
 * half and the PPU's on the right, as a reading aid rather than the real
 * pinout.
 */

import type { BoardDiagram, DiagramChip, MapWindow, Signal, Tap } from "../boards/types";
import type { BankWindows } from "../emulator";
import type { Box, Tone } from "./dies/die";

/** The drawing's size, in its own units. */
export const DIAGRAM_WIDTH = 640;
export const DIAGRAM_HEIGHT = 312;

const GAP = 8;

/** Where each kind of part goes. */
export type Zone = "prg" | "banking" | "chr" | "memory" | "sound" | "lockout";

/**
 * Where a board is drawn: its outline, the tab that carries the fingers,
 * the zones its parts go in, and which edge the connector is on. The zones
 * nearer the connector hold the ROMs and the banking chips; the far ones,
 * RAM, battery, sound and lockout.
 */
export interface BoardFrame {
  readonly board: Box;
  readonly tab: Box;
  readonly zones: Readonly<Record<Zone, Box>>;
  readonly edge: "top" | "bottom";
}

/** The Board Library's drawing: the connector along the bottom. */
export const LIBRARY_FRAME: BoardFrame = {
  board: { x: 12, y: 12, width: 616, height: 250 },
  tab: { x: 60, y: 262, width: 520, height: 42 },
  zones: {
    prg: { x: 40, y: 104, width: 156, height: 120 },
    banking: { x: 236, y: 104, width: 168, height: 120 },
    chr: { x: 444, y: 104, width: 156, height: 120 },
    memory: { x: 40, y: 36, width: 156, height: 52 },
    sound: { x: 236, y: 36, width: 168, height: 52 },
    lockout: { x: 444, y: 36, width: 156, height: 52 },
  },
  edge: "bottom",
};

function zoneOf(kind: DiagramChip["kind"]): Zone {
  switch (kind) {
    case "prg-rom":
      return "prg";
    case "chr-rom":
    case "chr-ram":
      return "chr";
    case "mapper":
    case "logic":
      return "banking";
    case "prg-ram":
    case "battery":
      return "memory";
    case "audio":
      return "sound";
    case "cic":
      return "lockout";
  }
}

function toneOfChip(kind: DiagramChip["kind"]): Tone {
  switch (kind) {
    case "prg-rom":
      return "cpu";
    case "chr-rom":
    case "chr-ram":
      return "ppu";
    case "prg-ram":
    case "battery":
      return "wram";
    case "mapper":
    case "logic":
      return "glue";
    case "audio":
      return "apu";
    case "cic":
      return "nmi";
  }
}

/** The colour of a console signal: whose bus it belongs to. */
export function toneOfSignal(signal: Signal): Tone {
  switch (signal) {
    case "cpu-address":
    case "cpu-data":
    case "cpu-rw":
    case "m2":
    case "romsel":
      return "cpu";
    case "ppu-address":
    case "ppu-rd":
    case "ppu-wr":
      return "ppu";
    case "irq":
      return "nmi";
    case "ciram-a10":
    case "ciram-ce":
      return "wram";
    case "audio":
      return "apu";
  }
}

/** A signal's name, as the cartridge connector's pinout writes it. */
export function signalName(signal: Signal): string {
  switch (signal) {
    case "cpu-address":
      return "CPU address";
    case "cpu-data":
      return "CPU data";
    case "cpu-rw":
      return "CPU R/W";
    case "m2":
      return "M2 (CPU clock)";
    case "romsel":
      return "/ROMSEL";
    case "ppu-address":
      return "PPU address";
    case "ppu-rd":
      return "PPU /RD";
    case "ppu-wr":
      return "PPU /WR";
    case "irq":
      return "/IRQ";
    case "ciram-a10":
      return "CIRAM A10";
    case "ciram-ce":
      return "CIRAM /CE";
    case "audio":
      return "Audio in and out";
  }
}

/** A part, placed. */
export interface PlacedChip extends Box {
  readonly chip: DiagramChip;
  readonly tone: Tone;
  /** A square package for a custom chip, a long one with two rows of pins for the rest. */
  readonly package: "square" | "dip";
}

/** A copper trace. */
export interface Trace {
  readonly d: string;
  readonly tone: Tone;
  /** A bus between parts, a signal the banking chip taps, or bank lines it drives. */
  readonly kind: "bus" | "tap" | "bank";
  /** The signal, on a tap. */
  readonly tap?: Tap;
}

export interface BoardLayout {
  readonly board: Box;
  readonly tab: Box;
  readonly fingers: readonly (Box & { readonly tone: Tone })[];
  readonly chips: readonly PlacedChip[];
  readonly traces: readonly Trace[];
}

/** Splits `zone` among `count` parts: in a column, or for many parts two columns. */
function slots(zone: Box, count: number, across: boolean): Box[] {
  const columns = across ? count : count > 3 ? 2 : 1;
  const rows = Math.ceil(count / columns);
  const width = (zone.width - GAP * (columns - 1)) / columns;
  const height = (zone.height - GAP * (rows - 1)) / rows;
  return Array.from({ length: count }, (_, index) => ({
    x: zone.x + (index % columns) * (width + GAP),
    y: zone.y + Math.floor(index / columns) * (height + GAP),
    width,
    height,
  }));
}

/** A square of side `side` in the middle of `slot`. */
function squareIn(slot: Box): Box {
  const side = Math.min(slot.width, slot.height);
  return {
    x: slot.x + (slot.width - side) / 2,
    y: slot.y + (slot.height - side) / 2,
    width: side,
    height: side,
  };
}

/** Whether any window in `windows` is switched. */
function switches(windows: readonly MapWindow[]): boolean {
  return windows.some(
    (window) => window.kind === "switchable-rom" || window.kind === "switchable-ram",
  );
}

/** The zones of `diagram`'s parts, each with its parts in order. */
function partsByZone(diagram: BoardDiagram): Map<Zone, DiagramChip[]> {
  const byZone = new Map<Zone, DiagramChip[]>();
  for (const chip of diagram.chips) {
    const zone = zoneOf(chip.kind);
    byZone.set(zone, [...(byZone.get(zone) ?? []), chip]);
  }
  return byZone;
}

/** Lays out `diagram` for drawing in `frame`. */
export function layoutBoard(diagram: BoardDiagram, frame: BoardFrame = LIBRARY_FRAME): BoardLayout {
  const { board, tab, zones } = frame;
  const byZone = partsByZone(diagram);
  const chips: PlacedChip[] = [];
  for (const [zone, members] of byZone) {
    const across = zone === "memory" || zone === "sound" || zone === "lockout";
    slots(zones[zone], members.length, across).forEach((slot, index) => {
      const chip = members[index];
      if (chip === undefined) {
        return;
      }
      const square = chip.kind === "mapper";
      chips.push({
        ...(square ? squareIn(slot) : slot),
        chip,
        tone: toneOfChip(chip.kind),
        package: square ? "square" : "dip",
      });
    });
  }

  const top = frame.edge === "top";
  const fingerCount = diagram.connector / 2;
  const pitch = (tab.width - 24) / fingerCount;
  const fingers = Array.from({ length: fingerCount }, (_, index) => {
    const tone: Tone = index < fingerCount / 2 ? "cpu" : "ppu";
    return {
      x: tab.x + 12 + index * pitch + 1,
      y: top ? tab.y + 4 : tab.y + 14,
      width: pitch - 2,
      height: tab.height - 18,
      tone,
    };
  });

  const n = (value: number) => String(value);
  const has = (zone: Zone) => byZone.has(zone);
  const centre = (zone: Zone) => zones[zone].x + zones[zone].width / 2;
  const middle = (zone: Zone) => zones[zone].y + zones[zone].height / 2;
  /** A zone's side towards the connector, and its side away from it. */
  const near = (zone: Zone) => (top ? zones[zone].y : zones[zone].y + zones[zone].height);
  const far = (zone: Zone) => (top ? zones[zone].y + zones[zone].height : zones[zone].y);
  /** Where traces leave the connector: the tab's edge on the board. */
  const edge = top ? tab.y + tab.height : tab.y;
  /** Away from the connector, by `distance`. */
  const away = (distance: number) => edge + (top ? distance : -distance);

  const traces: Trace[] = [];
  if (has("prg")) {
    traces.push({
      d: `M${n(centre("prg"))} ${n(edge)}V${n(near("prg"))}`,
      tone: "cpu",
      kind: "bus",
    });
  }
  if (has("chr")) {
    traces.push({
      d: `M${n(centre("chr"))} ${n(edge)}V${n(near("chr"))}`,
      tone: "ppu",
      kind: "bus",
    });
  }
  if (has("memory") && has("prg")) {
    traces.push({
      d: `M${n(centre("prg"))} ${n(far("prg"))}V${n(near("memory"))}`,
      tone: "cpu",
      kind: "bus",
    });
  }
  if (has("lockout")) {
    const right = board.x + board.width - 12;
    traces.push({
      d: `M${n(tab.x + tab.width - 16)} ${n(edge)}V${n(away(10))}H${n(right)}V${n(middle("lockout"))}H${n(zones.lockout.x + zones.lockout.width)}`,
      tone: "nmi",
      kind: "bus",
    });
  }
  if (has("sound") && has("banking")) {
    traces.push({
      d: `M${n(centre("sound"))} ${n(near("sound"))}V${n(far("banking"))}`,
      tone: "apu",
      kind: "bus",
    });
  }
  if (has("banking")) {
    const taps = diagram.taps;
    const span = zones.banking.width - 24;
    taps.forEach((tap, index) => {
      const x =
        zones.banking.x + 12 + (taps.length === 1 ? span / 2 : (index * span) / (taps.length - 1));
      traces.push({
        d: `M${n(x)} ${n(edge)}V${n(near("banking"))}`,
        tone: toneOfSignal(tap.signal),
        kind: "tap",
        tap,
      });
    });
    const y = middle("banking");
    if (has("prg") && switches(diagram.cpu)) {
      traces.push({
        d: `M${n(zones.banking.x)} ${n(y)}H${n(zones.prg.x + zones.prg.width)}`,
        tone: "cpu",
        kind: "bank",
      });
    }
    if (has("chr") && switches(diagram.ppu)) {
      traces.push({
        d: `M${n(zones.banking.x + zones.banking.width)} ${n(y)}H${n(zones.chr.x)}`,
        tone: "ppu",
        kind: "bank",
      });
    }
  }
  return { board, tab, fingers, chips, traces };
}

/** One slice of a memory map, placed along its bar. */
export interface MapSegment {
  readonly window: MapWindow;
  /** Where it starts and how much it covers, as fractions of the bar. */
  readonly offset: number;
  readonly share: number;
  /** Its addresses, such as `$8000–$BFFF`. */
  readonly range: string;
  /** Which bank it shows now, on the board running, if it switches. */
  readonly now: string | undefined;
}

function hex4(value: number): string {
  return `$${value.toString(16).toUpperCase().padStart(4, "0")}`;
}

/**
 * The bar for `windows`, which cover `start` up to `end`. Given the running
 * board's `banks` (from the CPU's or PPU's side, by `side`), switched slices
 * say which bank they show now.
 */
export function mapSegments(
  windows: readonly MapWindow[],
  start: number,
  end: number,
  live?: { readonly banks: BankWindows; readonly side: "cpu" | "ppu" },
): MapSegment[] {
  const length = end - start;
  return windows.map((window) => {
    let now: string | undefined;
    if (live !== undefined && window.kind === "switchable-rom") {
      const offsets = live.side === "cpu" ? live.banks.prg : live.banks.chr;
      const unit = live.side === "cpu" ? 0x2000 : 0x400;
      const base = live.side === "cpu" ? 0x8000 : 0x0000;
      const offset = offsets[(window.start - base) / unit];
      now =
        offset === undefined || window.start < base
          ? undefined
          : `bank ${String(Math.floor(offset / window.size))}`;
    }
    return {
      window,
      offset: (window.start - start) / length,
      share: window.size / length,
      range: `${hex4(window.start)}–${hex4(window.start + window.size - 1)}`,
      now,
    };
  });
}

/** Which side of the cartridge a memory map is: the CPU's $6000–$FFFF or the PPU's $0000–$1FFF. */
export type MapSide = "cpu" | "ppu";

/**
 * The parts behind one slice of a board's memory map: the memory a read
 * there lands in (the board's RAM chip, or the banking chip when the RAM is
 * inside it; a battery keeps RAM), and, if the slice switches, the chips
 * that switch it. Nothing is behind open bus.
 */
export function partsOfWindow(
  diagram: BoardDiagram,
  side: MapSide,
  window: MapWindow,
): readonly DiagramChip[] {
  const has = (kind: DiagramChip["kind"]) => diagram.chips.some((chip) => chip.kind === kind);
  const ram = window.kind === "ram" || window.kind === "switchable-ram";
  const rom = window.kind === "fixed-rom" || window.kind === "switchable-rom";
  const switched = window.kind === "switchable-rom" || window.kind === "switchable-ram";
  const banking = (kind: DiagramChip["kind"]) => kind === "mapper" || kind === "logic";
  const memory = (kind: DiagramChip["kind"]): boolean => {
    if (side === "ppu") {
      return (rom && kind === "chr-rom") || (ram && kind === "chr-ram");
    }
    if (rom) {
      return kind === "prg-rom";
    }
    return (
      ram && (kind === "prg-ram" || kind === "battery" || (kind === "mapper" && !has("prg-ram")))
    );
  };
  return diagram.chips.filter((chip) => memory(chip.kind) || (switched && banking(chip.kind)));
}

/** `items` as a list in words: "a", "a and b", "a, b and c". */
function inWords(items: readonly string[]): string {
  const last = items.at(-1) ?? "";
  return items.length < 2 ? last : `${items.slice(0, -1).join(", ")} and ${last}`;
}

/**
 * Which of a board's address ranges its banking hardware switches, in a
 * sentence, or undefined if it switches none.
 */
export function switchedRanges(diagram: BoardDiagram): string | undefined {
  const switched = (windows: readonly MapWindow[], start: number, end: number) =>
    mapSegments(windows, start, end)
      .filter(({ window }) => window.kind === "switchable-rom" || window.kind === "switchable-ram")
      .map((segment) => segment.range);
  const sides = [
    { ranges: switched(diagram.cpu, 0x6000, 0x10000), whose: "the CPU's" },
    { ranges: switched(diagram.ppu, 0x0000, 0x2000), whose: "the PPU's" },
  ].filter((side) => side.ranges.length > 0);
  return sides.length === 0
    ? undefined
    : `On this board it switches ${sides.map((side) => `${inWords(side.ranges)} of ${side.whose} addresses`).join(", and ")}.`;
}
