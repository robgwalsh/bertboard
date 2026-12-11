/**
 * The Board Library as a Markdown page, `docs/boards.md`: every cartridge
 * board it knows, by who made it, whether the emulator runs it, and what is
 * on it, each linking to its NESdev wiki page. `boards-page.test.ts` keeps
 * the page in step with the entries and the core (`pnpm vitest -u
 * src/boards` writes it again).
 */

import type { SupportedBoard } from "../emulator";
import { FAMILIES, entryForBoard, isEmulated } from "./catalogue";
import type { BoardDiagram, BoardEntry, Region } from "./types";

const REGIONS: Readonly<Record<Region, string>> = {
  JP: "Japan",
  NA: "North America",
  PAL: "PAL regions",
  worldwide: "Worldwide",
};

const NAMETABLES: Readonly<Record<BoardDiagram["nametables"], string>> = {
  "solder-pad": "fixed mirroring",
  mapper: "switchable mirroring",
  "single-screen": "single screen",
  "four-screen": "four screens",
  "per-1k": "mirroring per 1 KiB",
};

/** `text` made safe in a table cell. */
function cell(text: string): string {
  return text.replaceAll("|", "\\|");
}

/** What is on the board beyond its ROMs, in a few words. */
export function features({ chips, taps, nametables }: BoardDiagram): string {
  const has = (kind: BoardDiagram["chips"][number]["kind"]) =>
    chips.some((chip) => chip.kind === kind);
  return [
    has("prg-ram") && (has("battery") ? "battery-backed RAM" : "work RAM"),
    has("chr-ram") && "CHR RAM",
    taps.some((tap) => tap.signal === "irq") && "IRQ",
    (has("audio") || taps.some((tap) => tap.signal === "audio")) && "extra sound",
    NAMETABLES[nametables],
  ]
    .filter((feature) => feature !== false)
    .join(", ");
}

function row(entry: BoardEntry, emulated: boolean): string {
  return [
    "",
    emulated ? "✅" : "",
    `[${cell(entry.name)}](${entry.wiki})`,
    cell(entry.aka.join(", ")),
    entry.mappers.join(", "),
    cell(entry.maker),
    entry.year === undefined ? "" : String(entry.year),
    REGIONS[entry.region],
    cell(entry.bankingChip ?? "none"),
    features(entry.diagram),
    "",
  ]
    .join(" | ")
    .trim();
}

/** The page: every entry by family, and the boards the core runs. */
export function boardsPage(
  entries: readonly BoardEntry[],
  supported: readonly SupportedBoard[],
): string {
  const emulated = entries.filter((entry) => isEmulated(entry, supported));
  const mappers = [...new Set(supported.map((board) => board.mapper))].sort((a, b) => a - b);
  const lines = [
    "# Cartridge boards",
    "",
    "<!-- Written by `pnpm vitest -u src/boards` (in web/) from the Board Library's entries (web/src/boards/) and the boards the core runs. Do not edit it by hand. -->",
    "",
    "An NES cartridge is a circuit board, not just a ROM. The console can only see 32 KiB of program and 8 KiB of graphics at once, so bigger games carry banking hardware that swaps pieces in and out: a few off-the-shelf logic chips, or a custom mapper chip that can also count scanlines, add RAM or make sound. An emulator has to model each board's hardware; ROM files name it by an iNES mapper number.",
    "",
    `The emulator runs **${String(emulated.length)} of the ${String(entries.length)} boards** listed here (iNES mappers ${mappers.join(", ")}). Each board links to its page on the NESdev wiki. How well each one is emulated is on the [conformance scoreboard](conformance.md), where Holy Mapperel checks every size and bank of most of them.`,
    "",
    "## By maker",
    "",
    "| Made by | Boards | Emulated |",
    "|---|--:|--:|",
  ];
  const families = FAMILIES.map((heading) => ({
    ...heading,
    entries: entries.filter((entry) => entry.family === heading.family),
  })).filter((family) => family.entries.length > 0);
  for (const family of families) {
    const running = family.entries.filter((entry) => emulated.includes(entry));
    lines.push(
      `| ${family.title} | ${String(family.entries.length)} | ${String(running.length)} |`,
    );
  }
  for (const family of families) {
    lines.push(
      "",
      `## ${family.title}`,
      "",
      "| Emulated | Board | Also called | Mapper | Made by | Year | Region | Banking | On the board |",
      "|:-:|---|---|---|---|--:|---|---|---|",
      ...family.entries.map((entry) => row(entry, emulated.includes(entry))),
    );
  }
  lines.push(
    "",
    "## The boards the core runs",
    "",
    "Some boards come in variants the core tells apart by ROM size or NES 2.0 submapper, and some mapper numbers cover more than one board: mapper 78 is both Holy Diver's board and Cosmo Carrier's, wired differently.",
    "",
    "| Mapper | The core's name | Banking chip | Board |",
    "|--:|---|---|---|",
    ...[...supported]
      .sort((a, b) => a.mapper - b.mapper)
      .map((board) => {
        const entry = entryForBoard(board.board);
        const name = entry === undefined ? "" : `[${cell(entry.name)}](${entry.wiki})`;
        return `| ${String(board.mapper)} | ${cell(board.board)} | ${cell(board.bankingChip ?? "none")} | ${name} |`;
      }),
  );
  return `${lines.join("\n")}\n`;
}
