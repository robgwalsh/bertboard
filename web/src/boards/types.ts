/**
 * The shape of an entry in the Board Library: a cartridge board's name and
 * where it comes from, the description of the board its drawing and memory
 * map are drawn from, and its page on the NESdev wiki, which tells the rest.
 */

/** Who made boards like this. */
export type Family =
  | "nintendo-discrete" // Nintendo boards built from off-the-shelf 74-series logic
  | "nintendo-mmc" // Nintendo boards with a Nintendo ASIC (MMC1-MMC6)
  | "japan-licensee" // Famicom licensees' own chips (Konami, Namco, Sunsoft, Bandai, Jaleco, Irem, Taito...)
  | "tengen" // Atari Games / Tengen
  | "unlicensed" // Color Dreams, Camerica/Codemasters, AVE...
  | "homebrew"; // modern boards (e.g. Action 53)

export type Region = "JP" | "NA" | "PAL" | "worldwide";

/** A part on the board. */
export interface DiagramChip {
  readonly kind:
    | "prg-rom"
    | "chr-rom"
    | "chr-ram"
    | "prg-ram"
    | "battery"
    | "mapper" // a custom banking ASIC (MMC1, VRC6...)
    | "logic" // an off-the-shelf 74-series chip (74HC161, 74HC32...)
    | "cic" // the lockout chip (10NES) or its absence/defeat circuit
    | "audio"; // a separate sound chip, if not inside the mapper
  /** Printed on the chip, e.g. "MMC1B2", "74HC161", "PRG ROM". */
  readonly label: string;
  /** Size or variant, e.g. "128-256 KiB", "8 KiB", "" if not applicable. */
  readonly size: string;
  /** One or two sentences: what this part does on this board. */
  readonly note: string;
}

/** A console signal the banking hardware listens to or drives. */
export type Signal =
  | "cpu-address"
  | "cpu-data"
  | "cpu-rw"
  | "m2"
  | "romsel" // /ROMSEL (CPU $8000-$FFFF select)
  | "ppu-address"
  | "ppu-rd"
  | "ppu-wr"
  | "irq"
  | "ciram-a10" // which nametable RAM half
  | "ciram-ce" // console nametable RAM enable (four-screen, ROM nametables)
  | "audio"; // Famicom expansion audio in/out

export interface Tap {
  readonly signal: Signal;
  /** Which pins, e.g. "A13-A14", "D0 and D7", "A12 (scanline counter)". */
  readonly pins: string;
}

/** One slice of the CPU's $6000-$FFFF or the PPU's $0000-$1FFF. */
export interface MapWindow {
  readonly start: number; // e.g. 0x8000
  readonly size: number; // bytes, e.g. 0x4000
  readonly kind: "fixed-rom" | "switchable-rom" | "ram" | "switchable-ram" | "open";
  /** Short label, e.g. "last bank", "16 KiB bank", "battery RAM", "nothing". */
  readonly label: string;
}

export interface BoardDiagram {
  /** 60 for Famicom-only boards, 72 for NES boards; pick the board's home console. */
  readonly connector: 60 | 72;
  readonly chips: readonly DiagramChip[];
  /** What the banking hardware is wired to. Empty for NROM. */
  readonly taps: readonly Tap[];
  /** $6000-$FFFF, in order, covering it with no gaps. */
  readonly cpu: readonly MapWindow[];
  /** $0000-$1FFF, in order, covering it with no gaps. */
  readonly ppu: readonly MapWindow[];
  /** How nametables are arranged. */
  readonly nametables:
    | "solder-pad" // fixed H/V, by a solder pad or by the board's wiring
    | "mapper" // H/V (and maybe single-screen) chosen by a register
    | "single-screen" // one screen, chosen by a register
    | "four-screen" // extra RAM on the cartridge
    | "per-1k"; // banking chip picks CIRAM A10 for each 1 KiB (e.g. TxSROM)
}

export interface Reference {
  readonly label: string;
  readonly url: string;
}

export interface BoardEntry {
  /** kebab-case, stable, e.g. "gxrom", "mmc3-txrom". */
  readonly id: string;
  /** Common name, e.g. "GxROM", "MMC3 (TxROM)". */
  readonly name: string;
  /** The board's page on the NESdev wiki, which its row in the library opens. */
  readonly wiki: string;
  /** Other names: board codes, chip names, e.g. ["MHROM", "GNROM"]. */
  readonly aka: readonly string[];
  /** iNES mapper numbers, e.g. [66]. */
  readonly mappers: readonly number[];
  readonly family: Family;
  /** Who designed/made it, e.g. "Nintendo", "Konami", "Color Dreams". */
  readonly maker: string;
  /** Year of the first game released on it, if sourced; otherwise undefined. */
  readonly year: number | undefined;
  readonly region: Region;
  /** The chip that does the banking, e.g. "MMC1", "74HC161", or undefined for none. */
  readonly bankingChip: string | undefined;
  readonly diagram: BoardDiagram;
  /** Every page a fact above came from. */
  readonly references: readonly Reference[];
}
