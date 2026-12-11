/**
 * The Board Library's entries, grouped by who made the boards, and the link
 * between them and the boards the emulator core runs.
 */

import type { SupportedBoard } from "../emulator";
import { LICENSEE_BOARDS } from "./licensees";
import { DISCRETE_BOARDS } from "./nintendo-discrete";
import { MMC_BOARDS } from "./nintendo-mmc";
import type { BoardEntry, Family } from "./types";
import { UNLICENSED_BOARDS } from "./unlicensed";

/** Every entry, Nintendo's first. */
export const BOARD_ENTRIES: readonly BoardEntry[] = [
  ...DISCRETE_BOARDS,
  ...MMC_BOARDS,
  ...LICENSEE_BOARDS,
  ...UNLICENSED_BOARDS,
];

/** A heading for the entries of one family, in the order the library shows them. */
export interface FamilyHeading {
  readonly family: Family;
  readonly title: string;
}

export const FAMILIES: readonly FamilyHeading[] = [
  {
    family: "nintendo-discrete",
    title: "Nintendo's discrete-logic boards",
  },
  {
    family: "nintendo-mmc",
    title: "Nintendo's mapper chips",
  },
  {
    family: "japan-licensee",
    title: "Famicom licensees' boards",
  },
  {
    family: "tengen",
    title: "Tengen",
  },
  {
    family: "unlicensed",
    title: "Unlicensed boards",
  },
  {
    family: "homebrew",
    title: "Homebrew",
  },
];

/**
 * Which entry tells the story of each board the core runs, by the core's
 * name for it ({@link SupportedBoard.board}).
 */
const ENTRY_OF_CORE_BOARD: ReadonlyMap<string, string> = new Map([
  ["NROM", "nrom"],
  ["SxROM", "mmc1-sxrom"],
  ["UxROM", "uxrom"],
  ["CNROM", "cnrom"],
  ["TxROM", "mmc3-txrom"],
  ["AxROM", "axrom"],
  ["PxROM", "mmc2-pxrom"],
  ["FxROM", "mmc4-fxrom"],
  ["Color Dreams", "color-dreams"],
  ["CPROM", "cprom"],
  ["Action 53", "action-53"],
  ["BNROM", "bnrom"],
  ["NINA-001", "nina-001"],
  ["GxROM", "gxrom"],
  ["FME-7", "sunsoft-fme7"],
  ["Camerica", "camerica-bf909x"],
  ["Cosmo Carrier", "mapper-78"],
  ["Holy Diver", "mapper-78"],
  ["NINA-03/06", "nina-03-06"],
  ["TxSROM", "mmc3-txsrom"],
  ["TQROM", "mmc3-tqrom"],
  ["UNROM-180", "unrom-180"],
  ["DxROM", "namco-108-dxrom"],
]);

/** The entry called `id`. */
export function entryById(id: string): BoardEntry | undefined {
  return BOARD_ENTRIES.find((entry) => entry.id === id);
}

/** The entry for a board the core runs, by the core's name for it. */
export function entryForBoard(board: string): BoardEntry | undefined {
  const id = ENTRY_OF_CORE_BOARD.get(board);
  return id === undefined ? undefined : entryById(id);
}

/** The first entry for iNES mapper `mapper`, for a cartridge the core cannot run. */
export function entryForMapper(mapper: number): BoardEntry | undefined {
  return BOARD_ENTRIES.find((entry) => entry.mappers.includes(mapper));
}

/** Whether the core runs any of the boards `entry` tells of. */
export function isEmulated(entry: BoardEntry, supported: readonly SupportedBoard[]): boolean {
  return supported.some((board) => ENTRY_OF_CORE_BOARD.get(board.board) === entry.id);
}

/** The entries whose name, other names, maker or mapper numbers contain `query`. */
export function filterBoards(entries: readonly BoardEntry[], query: string): readonly BoardEntry[] {
  const words = query.trim().toLowerCase();
  if (words === "") {
    return entries;
  }
  return entries.filter((entry) =>
    [
      entry.name,
      entry.maker,
      ...entry.aka,
      ...entry.mappers.map((mapper) => `mapper ${String(mapper)}`),
    ].some((text) => text.toLowerCase().includes(words)),
  );
}
