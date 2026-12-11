/**
 * The cartridge in the mainboard's slot, drawn as the Board Library draws
 * its board. The board's wiring comes from its library entry: the banking
 * chips (one custom chip, or a few off-the-shelf logic chips, or none on
 * NROM), the lockout chip, a sound chip, and the console signals they tap.
 * Its memory comes from the cartridge itself, whose header says exactly how
 * much ROM and RAM it has and whether a battery keeps the RAM, where the
 * entry can only give the range its board family was made in.
 */

import { entryForBoard } from "../boards/catalogue";
import type { BoardDiagram, BoardEntry, DiagramChip } from "../boards/types";
import type { Cartridge } from "../emulator";
import { layoutBoard, type PlacedChip, type Trace } from "./board-diagram";
import { CARTRIDGE_FRAME } from "./motherboard";

function kib(bytes: number): string {
  return `${String(bytes / 1024)} KiB`;
}

/** What a part does, when the board's entry does not say. */
const NOTES: Readonly<Record<"prg-rom" | "chr-rom" | "chr-ram" | "prg-ram" | "battery", string>> = {
  "prg-rom": "The game's code and data, which the CPU reads at $8000–$FFFF.",
  "chr-rom": "The tiles' pixels, which the PPU reads at $0000–$1FFF.",
  "chr-ram": "RAM for the tiles' pixels: the game copies them in through $2007.",
  "prg-ram": "RAM for the CPU at $6000–$7FFF.",
  battery: "Keeps the cartridge's RAM powered while the console is off, so the game's saves last.",
};

/** The kinds of part an entry knows better than the cartridge's header. */
const WIRING: ReadonlySet<DiagramChip["kind"]> = new Set(["mapper", "logic", "cic", "audio"]);

/**
 * The parts on `cartridge`'s board: its memory as its header gives it, and
 * the rest as `entry` describes its board. RAM at `$6000` is a chip of its
 * own only where the entry draws one; on other boards it is inside the
 * banking chip.
 */
export function cartridgeParts(
  cartridge: Cartridge,
  entry: BoardEntry | undefined,
): readonly DiagramChip[] {
  const listed = entry?.diagram.chips ?? [];
  const noteOf = (kind: keyof typeof NOTES) =>
    listed.find((chip) => chip.kind === kind)?.note ?? NOTES[kind];
  const part = (kind: keyof typeof NOTES, label: string, size: string): DiagramChip => ({
    kind,
    label,
    size,
    note: noteOf(kind),
  });
  const chrRom = cartridge.chrLength - cartridge.chrRamLength;
  const ramChip =
    cartridge.prgRamLength > 0 &&
    (entry === undefined || listed.some((chip) => chip.kind === "prg-ram"));
  const memory = [
    part("prg-rom", "PRG ROM", kib(cartridge.prgRomLength)),
    ...(chrRom > 0 ? [part("chr-rom", "CHR ROM", kib(chrRom))] : []),
    ...(cartridge.chrRamLength > 0
      ? [part("chr-ram", "CHR RAM", kib(cartridge.chrRamLength))]
      : []),
    ...(ramChip ? [part("prg-ram", "PRG RAM", kib(cartridge.prgRamLength))] : []),
    ...(cartridge.battery ? [part("battery", "Battery", "")] : []),
  ];
  const wiring =
    entry === undefined
      ? cartridge.bankingChip === undefined
        ? []
        : [{ kind: "mapper" as const, label: cartridge.bankingChip, size: "", note: "" }]
      : listed.filter((chip) => WIRING.has(chip.kind));
  return [...memory, ...wiring];
}

/** The board `cartridge` is on, as a diagram of the parts on it; `entry` describes the board. */
export function cartridgeDiagram(
  cartridge: Cartridge,
  entry: BoardEntry | undefined = entryForBoard(cartridge.board),
): BoardDiagram {
  const chips = cartridgeParts(cartridge, entry);
  return entry === undefined
    ? { connector: 72, chips, taps: [], cpu: [], ppu: [], nametables: "solder-pad" }
    : { ...entry.diagram, chips };
}

/** The parts of the cartridge that open a view of the cartridge, by the view they open. */
export type CartridgePart = "prg" | "chr" | "mapper";

/** Which view a kind of part opens, if any. */
export function partOpened(kind: DiagramChip["kind"]): CartridgePart | undefined {
  switch (kind) {
    case "prg-rom":
      return "prg";
    case "chr-rom":
    case "chr-ram":
      return "chr";
    case "mapper":
    case "logic":
      return "mapper";
    case "prg-ram":
    case "battery":
    case "cic":
    case "audio":
      return undefined;
  }
}

/** The cartridge's board laid out under the slot. */
export interface CartridgeLayout {
  readonly traces: readonly Trace[];
  /** The parts that open a view, by the view: the banking chips open the mapper's together. */
  readonly opens: Readonly<Record<CartridgePart, readonly PlacedChip[]>>;
  /** The rest, which only explain themselves. */
  readonly others: readonly PlacedChip[];
}

/** Lays `cartridge`'s board out in the mainboard's slot; `entry` describes the board. */
export function cartridgeLayout(
  cartridge: Cartridge,
  entry: BoardEntry | undefined = entryForBoard(cartridge.board),
): CartridgeLayout {
  const layout = layoutBoard(cartridgeDiagram(cartridge, entry), CARTRIDGE_FRAME);
  const of = (part: CartridgePart) =>
    layout.chips.filter((placed) => partOpened(placed.chip.kind) === part);
  return {
    traces: layout.traces,
    opens: { prg: of("prg"), chr: of("chr"), mapper: of("mapper") },
    others: layout.chips.filter((placed) => partOpened(placed.chip.kind) === undefined),
  };
}
