/**
 * The cartridge as the Hardware panel draws it: program ROM, character
 * memory and the mapper between them, with each board's registers decoded
 * and the frame's writes to them explained.
 *
 * - https://www.nesdev.org/wiki/Mapper
 * - https://www.nesdev.org/wiki/MMC1
 * - https://www.nesdev.org/wiki/MMC3
 * - https://www.nesdev.org/wiki/MMC2
 * - https://www.nesdev.org/wiki/UxROM
 * - https://www.nesdev.org/wiki/CNROM
 * - https://www.nesdev.org/wiki/AxROM
 * - https://www.nesdev.org/wiki/MMC4
 * - https://www.nesdev.org/wiki/GxROM
 * - https://www.nesdev.org/wiki/Color_Dreams
 * - https://www.nesdev.org/wiki/CPROM
 * - https://www.nesdev.org/wiki/INES_Mapper_034
 * - https://www.nesdev.org/wiki/NINA-003-006
 * - https://www.nesdev.org/wiki/INES_Mapper_071
 * - https://www.nesdev.org/wiki/INES_Mapper_078
 * - https://www.nesdev.org/wiki/INES_Mapper_180
 * - https://www.nesdev.org/wiki/INES_Mapper_206
 * - https://www.nesdev.org/wiki/TxSROM
 * - https://www.nesdev.org/wiki/TQROM
 * - https://www.nesdev.org/wiki/Mirroring
 */

import type { MapperState, Mirroring, NametablePage } from "../../chip-state";
import type { Cartridge, FrameSnapshot } from "../../emulator";
import { AccessKind } from "../../trace/events";
import type { FrameTraffic } from "../../trace/traffic";
import { chrSizes, partInfo } from "../hardware-parts";
import { reachesRegisters } from "../xray-model";
import {
  bit,
  bits,
  dollar,
  field,
  heatOf,
  row,
  type CycleAt,
  type Die,
  type DieBlock,
  type RegisterGroup,
  type RegisterRow,
} from "./die";
import { busDot } from "./glue";
import { CARTRIDGE_HEIGHT, CARTRIDGE_WIDTH, cartridgeBoxes } from "./cartridge-floorplan";

/** The value of the register named `name`. */
export function registerValue(state: MapperState, name: string): number | undefined {
  return state.registers.find((register) => register.name === name)?.value;
}

/** How the nametables mirror, in words. */
export function mirroringText(mirroring: Mirroring): string {
  switch (mirroring) {
    case "horizontal":
      return "horizontal: $2000 and $2400 are one screen, $2800 and $2C00 the other (for vertical scrolling)";
    case "vertical":
      return "vertical: $2000 and $2800 are one screen, $2400 and $2C00 the other (for horizontal scrolling)";
    case "four-screen":
      return "four screens, with RAM on the cartridge";
    case "single-lower":
      return "one screen: all four show the first";
    case "single-upper":
      return "one screen: all four show the second";
    case "per-screen":
      return "set nametable by nametable by the mapper";
  }
}

const PAGE_SLOTS: Readonly<Record<NametablePage, string>> = {
  "ciram-a": "A",
  "ciram-b": "B",
  "cart-a": "C",
  "cart-b": "D",
};

/**
 * Which screen of nametable memory each of the four nametables shows: A
 * and B are the console's RAM, C and D a four-screen cartridge's.
 */
export function screenSlots(pages: readonly NametablePage[]): readonly string[] {
  return pages.map((page) => PAGE_SLOTS[page]);
}

const MMC3_WINDOWS = {
  /** CHR mode 0: R0, R1 2 KiB at $0000, $0800; R2–R5 1 KiB at $1000–$1C00. Mode 1 swaps the halves. */
  chr: [0x0000, 0x0800, 0x1000, 0x1400, 0x1800, 0x1c00],
} as const;

/** What MMC3 register `n` (R0–R7) maps, given the bank select's modes. */
export function mmc3Target(n: number, select: number): string {
  const chrSwap = bit(select, 7) ? 0x1000 : 0;
  if (n <= 5) {
    const start = (MMC3_WINDOWS.chr[n] ?? 0) ^ chrSwap;
    const size = n <= 1 ? "2 KiB" : "1 KiB";
    return `${size} of tiles at ${dollar(start, 4)}`;
  }
  if (n === 6) {
    return `8 KiB of program at ${bit(select, 6) ? "$C000" : "$8000"}`;
  }
  return "8 KiB of program at $A000";
}

function mmc3Rows(state: MapperState): RegisterRow[] {
  const value = (name: string) => registerValue(state, name) ?? 0;
  const select = value("Bank select");
  return [
    row("$8000", "Bank select", dollar(select, 2), [
      field("7", "CHR mode", bit(select, 7) ? "2 KiB banks at $1000" : "2 KiB banks at $0000"),
      field(
        "6",
        "PRG mode",
        bit(select, 6) ? "R6 at $C000, $8000 fixed" : "R6 at $8000, $C000 fixed",
      ),
      field("2–0", "Next $8001 write", `R${String(bits(select, 2, 0))}`),
    ]),
    ...Array.from({ length: 8 }, (_, n) =>
      row(
        n === 0 ? "$8001" : undefined,
        `R${String(n)}`,
        dollar(value(`R${String(n)}`), 2),
        [],
        mmc3Target(n, select),
      ),
    ),
    row("$A001", "PRG RAM", dollar(value("PRG RAM protect"), 2), [
      field("7", "Enabled", bit(value("PRG RAM protect"), 7) ? "yes" : "no"),
      field("6", "Write-protected", bit(value("PRG RAM protect"), 6) ? "yes" : "no"),
    ]),
    row("$C000", "IRQ latch", String(value("IRQ latch")), [], "lines between interrupts, less one"),
    row(
      undefined,
      "IRQ counter",
      String(value("IRQ counter")),
      [],
      "counts down once a line, on A12 rising",
    ),
    row(
      "$C001",
      "IRQ reload",
      value("IRQ reload") === 1 ? "asked" : "no",
      [],
      "reloads at the next count",
    ),
    row(
      "$E000/$E001",
      "IRQ",
      value("IRQ enable") === 1 ? "on" : "off",
      [],
      state.irq ? "holding /IRQ low" : undefined,
    ),
  ];
}

const MMC1_MIRRORING = [
  "one screen, first",
  "one screen, second",
  "vertical",
  "horizontal",
] as const;
const MMC1_PRG_MODES = [
  "32 KiB at $8000",
  "32 KiB at $8000",
  "first bank fixed at $8000, switched at $C000",
  "switched at $8000, last bank fixed at $C000",
] as const;

function mmc1Rows(state: MapperState): RegisterRow[] {
  const value = (name: string) => registerValue(state, name) ?? 0;
  const control = value("Control");
  const writes = value("Shift writes");
  const shifted = value("Shift register") >> (5 - writes);
  return [
    row(
      "$8000–$FFFF",
      "Shift register",
      writes === 0 ? "empty" : `%${shifted.toString(2).padStart(writes, "0")}`,
      [],
      `${String(writes)} of 5 bits written, low bit first; the fifth write copies it to the register its address picks`,
    ),
    row("$8000", "Control", dollar(control, 2), [
      field("4", "CHR mode", bit(control, 4) ? "two 4 KiB banks" : "one 8 KiB bank"),
      field("3–2", "PRG mode", MMC1_PRG_MODES[bits(control, 3, 2)] ?? ""),
      field("1–0", "Mirroring", MMC1_MIRRORING[bits(control, 1, 0)] ?? ""),
    ]),
    row("$A000", "CHR bank 0", dollar(value("CHR bank 0"), 2), [], "tiles at $0000"),
    row("$C000", "CHR bank 1", dollar(value("CHR bank 1"), 2), [], "tiles at $1000, in 4 KiB mode"),
    row("$E000", "PRG bank", dollar(value("PRG bank"), 2), [
      field("4", "PRG RAM", bit(value("PRG bank"), 4) ? "off" : "on"),
      field("3–0", "Bank", `16 KiB bank ${String(bits(value("PRG bank"), 3, 0))}`),
    ]),
  ];
}

/** The MMC2's and MMC4's registers; `prg` says what their program bank switches. */
function latchChipRows(state: MapperState, prg: string): RegisterRow[] {
  const value = (name: string) => registerValue(state, name) ?? 0;
  return [
    row("$A000", "PRG bank", dollar(value("PRG bank"), 2), [], prg),
    row(
      "$B000",
      "CHR $0000, FD",
      dollar(value("CHR bank 0 FD"), 2),
      [],
      "4 KiB, while latch 0 holds FD",
    ),
    row(
      "$C000",
      "CHR $0000, FE",
      dollar(value("CHR bank 0 FE"), 2),
      [],
      "4 KiB, while latch 0 holds FE",
    ),
    row(
      "$D000",
      "CHR $1000, FD",
      dollar(value("CHR bank 1 FD"), 2),
      [],
      "4 KiB, while latch 1 holds FD",
    ),
    row(
      "$E000",
      "CHR $1000, FE",
      dollar(value("CHR bank 1 FE"), 2),
      [],
      "4 KiB, while latch 1 holds FE",
    ),
    row(
      undefined,
      "Latch 0",
      dollar(value("Latch 0"), 2),
      [],
      "flips when the PPU fetches tile $FD or $FE",
    ),
    row(
      undefined,
      "Latch 1",
      dollar(value("Latch 1"), 2),
      [],
      "flips when the PPU fetches tile $FD or $FE",
    ),
  ];
}

/** Namco 108 register `n` (R0–R7): what it maps. */
function namcoTarget(n: number): string {
  if (n <= 5) {
    return mmc3Target(n, 0);
  }
  return n === 6 ? "8 KiB of program at $8000" : "8 KiB of program at $A000";
}

/** The mapper's registers, decoded for the board in `cartridge`. */
export function mapperGroup(cartridge: Cartridge, state: MapperState): RegisterGroup {
  const value = (name: string) => registerValue(state, name) ?? 0;
  const mirroringRow = row(
    undefined,
    "Mirroring",
    state.mirroring,
    [],
    mirroringText(state.mirroring),
  );
  const chip = cartridge.bankingChip ?? "nothing";
  const summary = `On ${cartridge.board} boards the banks are switched by ${chip}.`;
  const latch = (title: string, rows: readonly RegisterRow[]): RegisterGroup => ({
    title,
    summary,
    rows: [...rows, mirroringRow],
  });
  const select = value("Bank select");
  switch (cartridge.board) {
    case "SxROM":
      return latch("MMC1", mmc1Rows(state));
    case "UxROM":
      return latch("UxROM latch", [
        row(
          "$8000–$FFFF",
          "Bank",
          String(value("Bank")),
          [],
          "16 KiB of program at $8000; the last bank stays at $C000",
        ),
      ]);
    case "UNROM-180":
      return latch("UNROM latch", [
        row(
          "$8000–$FFFF",
          "Bank",
          String(value("Bank")),
          [],
          "16 KiB of program at $C000; the first bank stays at $8000",
        ),
      ]);
    case "CNROM":
      return latch("CNROM latch", [
        row("$8000–$FFFF", "Bank", String(value("Bank")), [], "8 KiB of tiles at $0000"),
      ]);
    case "TxROM":
      return latch("MMC3", mmc3Rows(state));
    case "TxSROM":
      return latch("MMC3", [
        ...mmc3Rows(state),
        row(
          undefined,
          "Nametables",
          screenSlots(state.pages).join(" "),
          [],
          "bit 7 of each tile bank for $0000–$0FFF picks its nametable's screen; $A000 does nothing",
        ),
      ]);
    case "TQROM":
      return latch("MMC3", [
        ...mmc3Rows(state),
        row(
          undefined,
          "Tile RAM",
          "8 KiB",
          [],
          "a tile bank number with bit 6 set picks a kilobyte of RAM instead of ROM",
        ),
      ]);
    case "AxROM":
      return latch("AxROM latch", [
        row("$8000–$FFFF", "Bank select", dollar(select, 2), [
          field("4", "Nametable", bit(select, 4) ? "the second screen" : "the first screen"),
          field("2–0", "Bank", `32 KiB of program bank ${String(bits(select, 2, 0))}`),
        ]),
      ]);
    case "PxROM":
      return latch("MMC2", latchChipRows(state, "8 KiB at $8000"));
    case "FxROM":
      return latch("MMC4", latchChipRows(state, "16 KiB at $8000"));
    case "Color Dreams":
      return latch("Color Dreams latch", [
        row("$8000–$FFFF", "Bank select", dollar(select, 2), [
          field("7–4", "Tiles", `8 KiB bank ${String(bits(select, 7, 4))}`),
          field("3–2", "Lockout", "drove the circuit that stunned the lockout chip"),
          field("1–0", "Program", `32 KiB bank ${String(bits(select, 1, 0))}`),
        ]),
      ]);
    case "GxROM":
      return latch("GxROM latch", [
        row("$8000–$FFFF", "Bank select", dollar(select, 2), [
          field("5–4", "Program", `32 KiB bank ${String(bits(select, 5, 4))}`),
          field("1–0", "Tiles", `8 KiB bank ${String(bits(select, 1, 0))}`),
        ]),
      ]);
    case "NINA-03/06":
      return latch("NINA-03/06 latch", [
        row(
          "$4100–$5FFF",
          "Bank select",
          dollar(select, 2),
          [
            field("3", "Program", `32 KiB bank ${String(bits(select, 3, 3))}`),
            field("2–0", "Tiles", `8 KiB bank ${String(bits(select, 2, 0))}`),
          ],
          "answers where A8 is set",
        ),
      ]);
    case "CPROM":
      return latch("CPROM latch", [
        row("$8000–$FFFF", "Bank select", dollar(select, 2), [
          field("1–0", "Tiles", `4 KiB of RAM bank ${String(bits(select, 1, 0))} at $1000`),
        ]),
      ]);
    case "BNROM":
      return latch("BNROM latch", [
        row("$8000–$FFFF", "Bank select", dollar(select, 2), [], "32 KiB of program at $8000"),
      ]);
    case "NINA-001":
      return latch("NINA-001 latches", [
        row("$7FFD", "PRG bank", dollar(value("PRG bank"), 2), [], "32 KiB of program at $8000"),
        row("$7FFE", "CHR bank 0", dollar(value("CHR bank 0"), 2), [], "4 KiB of tiles at $0000"),
        row("$7FFF", "CHR bank 1", dollar(value("CHR bank 1"), 2), [], "4 KiB of tiles at $1000"),
      ]);
    case "Camerica":
      return latch("BF909x", [
        row(
          "$C000–$FFFF",
          "PRG bank",
          dollar(value("PRG bank"), 2),
          [],
          "16 KiB of program at $8000; the last bank stays at $C000",
        ),
      ]);
    case "Cosmo Carrier":
    case "Holy Diver": {
      const screens =
        cartridge.board === "Holy Diver"
          ? (["horizontal", "vertical"] as const)
          : (["the first screen", "the second screen"] as const);
      return latch("Mapper 78 latch", [
        row("$8000–$FFFF", "Bank select", dollar(select, 2), [
          field("7–4", "Tiles", `8 KiB bank ${String(bits(select, 7, 4))}`),
          field("3", "Mirroring", screens[bits(select, 3, 3)] ?? ""),
          field("2–0", "Program", `16 KiB bank ${String(bits(select, 2, 0))} at $8000`),
        ]),
      ]);
    }
    case "DxROM":
      return latch("Namco 108", [
        row("$8000", "Bank select", dollar(select, 2), [
          field("2–0", "Next $8001 write", `R${String(bits(select, 2, 0))}`),
        ]),
        ...Array.from({ length: 8 }, (_, n) =>
          row(
            n === 0 ? "$8001" : undefined,
            `R${String(n)}`,
            dollar(value(`R${String(n)}`), 2),
            [],
            namcoTarget(n),
          ),
        ),
      ]);
    default:
      return {
        title: cartridge.board,
        summary: `${cartridge.board} boards switch nothing: program ROM and tiles are wired straight to the console.`,
        rows: [mirroringRow],
      };
  }
}

/** A write to the cartridge's registers during the frame, and what it did. */
export interface MapperWrite {
  readonly index: number;
  readonly addr: number;
  readonly data: number;
  readonly meaning: string;
}

const MMC3_NAMES = [
  "Bank select",
  "Bank data",
  "Mirroring",
  "PRG RAM",
  "IRQ latch",
  "IRQ reload",
  "IRQ off",
  "IRQ on",
] as const;

/** What a write of `data` to `addr` does on `board`, which has no bank select to follow. */
function latchWrite(board: string, addr: number, data: number): string {
  const tiles = (bank: number) => `8 KiB tile bank ${String(bank)}`;
  const program = (bank: number) => `32 KiB program bank ${String(bank)}`;
  switch (board) {
    case "SxROM":
      return bit(data, 7)
        ? "resets the shift register"
        : `shifts in a ${String(data & 1)}, for the ${["control", "CHR bank 0", "CHR bank 1", "PRG bank"][bits(addr, 14, 13)] ?? ""} register`;
    case "UxROM":
      return `16 KiB program bank ${String(data)} at $8000`;
    case "UNROM-180":
      return `16 KiB program bank ${String(data & 7)} at $C000`;
    case "CNROM":
      return tiles(data);
    case "AxROM":
      return `${program(data & 7)}, screen ${bit(data, 4) ? "2" : "1"}`;
    case "PxROM":
    case "FxROM":
      return (
        [
          "",
          "",
          "PRG bank",
          "CHR $0000 FD",
          "CHR $0000 FE",
          "CHR $1000 FD",
          "CHR $1000 FE",
          "mirroring",
        ][(addr >> 12) & 7] ?? ""
      );
    case "Color Dreams":
      return `${program(data & 3)}, ${tiles(data >> 4)}`;
    case "GxROM":
      return `${program((data >> 4) & 3)}, ${tiles(data & 3)}`;
    case "NINA-03/06":
      return addr >= 0x8000
        ? "ignored: the latch is at $4100–$5FFF"
        : `${program((data >> 3) & 1)}, ${tiles(data & 7)}`;
    case "CPROM":
      return `4 KiB tile RAM bank ${String(data & 3)} at $1000`;
    case "BNROM":
      return program(data);
    case "NINA-001":
      switch (addr) {
        case 0x7ffd:
          return program(data & 1);
        case 0x7ffe:
          return `4 KiB tile bank ${String(data & 15)} at $0000`;
        case 0x7fff:
          return `4 KiB tile bank ${String(data & 15)} at $1000`;
        default:
          return "ignored: the latches are at $7FFD–$7FFF";
      }
    case "Camerica":
      if (addr >= 0xc000) {
        return `16 KiB program bank ${String(data & 15)} at $8000`;
      }
      if (addr < 0xa000) {
        const screen = bit(data, 4) ? "the second screen" : "the first screen";
        return addr >= 0x9000
          ? `one screen: ${screen}`
          : `one screen on Fire Hawk's board (${screen}); ignored on others`;
      }
      return "ignored";
    case "Cosmo Carrier":
    case "Holy Diver": {
      const mirroring =
        board === "Holy Diver"
          ? bit(data, 3)
            ? "vertical"
            : "horizontal"
          : bit(data, 3)
            ? "the second screen"
            : "the first screen";
      return `16 KiB program bank ${String(data & 7)} at $8000, ${tiles(data >> 4)}, ${mirroring}`;
    }
    default:
      return "ignored: the board has no registers";
  }
}

/** The frame's writes to the cartridge's registers, and to ROM, each explained for the board. */
export function mapperWrites(cartridge: Cartridge, snapshot: FrameSnapshot): MapperWrite[] {
  const { events } = snapshot;
  const { board } = cartridge;
  const mmc3 = board === "TxROM" || board === "TxSROM" || board === "TQROM";
  const writes: MapperWrite[] = [];
  let select: number | undefined;
  for (let i = 0; i < events.count; i++) {
    const addr = events.addrs[i] ?? 0;
    if (events.kinds[i] !== AccessKind.Write || (addr < 0x8000 && !reachesRegisters(board, addr))) {
      continue;
    }
    const data = events.data[i] ?? 0;
    let meaning: string;
    if (mmc3) {
      const register = ((addr >> 12) & 0x6) | (addr & 1);
      if (register === 0) {
        select = data;
        meaning = `the next write sets R${String(data & 7)}`;
      } else if (register === 1) {
        meaning =
          select === undefined
            ? "bank data, for the register selected before this frame"
            : `R${String(select & 7)} ← ${String(data)}: ${mmc3Target(select & 7, select)}`;
      } else {
        meaning = MMC3_NAMES[register] ?? "";
      }
    } else if (board === "DxROM") {
      const register = addr & 0xe001;
      if (register === 0x8000) {
        select = data;
        meaning = `the next write sets R${String(data & 7)}`;
      } else if (register === 0x8001) {
        meaning =
          select === undefined
            ? "bank data, for the register selected before this frame"
            : `R${String(select & 7)} ← ${String(data)}: ${namcoTarget(select & 7)}`;
      } else {
        meaning = "ignored: the Namco 108 answers only at $8000–$9FFF";
      }
    } else {
      meaning = latchWrite(board, addr, data);
    }
    writes.push({ index: i, addr, data, meaning });
  }
  return writes;
}

export type CartridgeBlock = "prg" | "mapper" | "chr";

function kib(bytes: number): string {
  return `${String(bytes / 1024)} KiB`;
}

/** What the cartridge view needs. */
export interface CartridgeInput {
  readonly cartridge: Cartridge;
  readonly mapper: MapperState;
  readonly snapshot: FrameSnapshot;
  readonly traffic: FrameTraffic;
  readonly cycle: CycleAt | undefined;
}

/** The blocks a cycle used: a ROM read, a register write, or a pattern fetch by the PPU. */
export function cartridgeBlocksUsed(cycle: CycleAt, board: string): Set<CartridgeBlock> {
  const used = new Set<CartridgeBlock>();
  if (cycle.kind === AccessKind.Write && reachesRegisters(board, cycle.addr)) {
    used.add("mapper");
  } else if (cycle.addr >= 0x8000) {
    used.add("prg");
  }
  const fetch = busDot(cycle.scanline, cycle.dot, cycle.rendering).fetch;
  if (fetch !== undefined && fetch >= 2) {
    used.add("chr");
  }
  return used;
}

/** The cartridge as its board: program ROM, the mapper if it has one, and the tiles. */
export function cartridgeDie({
  cartridge,
  mapper,
  snapshot,
  traffic,
  cycle,
}: CartridgeInput): Die<CartridgeBlock> {
  const hasMapper = cartridge.bankingChip !== undefined;
  const used =
    cycle === undefined ? new Set<CartridgeBlock>() : cartridgeBlocksUsed(cycle, cartridge.board);
  const writes = mapperWrites(cartridge, snapshot).length;
  const counts: Record<CartridgeBlock, number> = {
    prg: traffic.prgReads,
    mapper: writes,
    chr: snapshot.video.patternReads,
  };
  const boxes = cartridgeBoxes(hasMapper);
  const chrKind = cartridge.chrIsRam ? "RAM" : "ROM";
  const prgLines = [
    `${kib(cartridge.prgRomLength)} · ${String(cartridge.prgRomLength / 0x2000)} × 8 KiB`,
  ];
  const chrLines = [chrSizes(cartridge), `mirroring: ${mapper.mirroring}`];
  const block = (
    id: CartridgeBlock,
    title: string,
    lines: readonly string[],
  ): DieBlock<CartridgeBlock>[] => {
    const box = boxes[id];
    return box === undefined
      ? []
      : [
          {
            id,
            ...box,
            tone: id === "chr" ? "ppu" : id === "mapper" ? "glue" : "cpu",
            title,
            lines,
            lit: used.has(id),
            heat: heatOf(counts[id]),
            info: partInfo(id, cartridge),
            opens: false,
          },
        ];
  };
  return {
    width: CARTRIDGE_WIDTH,
    height: CARTRIDGE_HEIGHT,
    blocks: [
      ...block("prg", "Program ROM", prgLines),
      ...block("mapper", cartridge.bankingChip ?? "", [`${String(writes)} writes`]),
      ...block("chr", `Tile ${chrKind}`, chrLines),
    ],
  };
}
