/**
 * Shooterland's levels as ca65 source for the NES port (games/shooterland).
 *
 * The levels come from the `shooterland` package's `levels.json`, the same
 * data its TypeScript simulation plays, so the ROM and that simulation start
 * every level from identical boards. Everything the ROM would otherwise
 * compute with floating point (Rosco's milliseconds as 60 Hz ticks) is
 * computed here, the way the simulation does it, so the two agree exactly.
 */

/** One level as `levels.json` holds it (the package's `LevelData`). */
export interface Level {
  readonly world: number;
  readonly level: number;
  readonly bottomShooterSize: number;
  readonly rightShooterSize: number;
  readonly lairDelayMs: number;
  readonly roscoPeriodMs: number;
  readonly roscoStealAmount: number;
  readonly cells: readonly number[];
  readonly roscoSpeedUpPercent: number;
  readonly roscoSpeedUpIntervalMs: number;
  readonly message: string;
  readonly timeToBeat: number;
  readonly placeholder: boolean;
}

/** Cells on the 13x13 board. */
const CELLS = 169;
/** The intro page's text area, in characters. */
export const MESSAGE_COLUMNS = 28;
export const MESSAGE_ROWS = 19;
/** Level data fills 8 KB program banks from bank 0. */
const BANK_SIZE = 0x2000;
/** The run-length code: 3 bits of run less one, 5 bits of tile id. */
const MAX_RUN = 8;
const EMPTY_CODE = 31;
/** Every character the font has; messages may use no other. */
const FONT = /^[A-Za-z0-9 !"$'(),\-.:?/]*$/;

/** The simulation's `msToTicks`, floating point included. */
export function msToTicks(ms: number): number {
  return Math.max(0, Math.round((ms / 1000) * 60));
}

/**
 * Milliseconds whose ticks the ROM's integer formula, (3 ms + 25) / 50, puts
 * one too high: exact halves where the simulation's floating point rounds
 * down. Rosco's period after a speed-up can be any of 1000-65535 ms.
 */
export function roundDownExceptions(): number[] {
  const out: number[] = [];
  for (let ms = 1000; ms <= 0xffff; ms++) {
    if (Math.floor((3 * ms + 25) / 50) !== msToTicks(ms)) out.push(ms);
  }
  return out;
}

/** Word-wraps a message to the intro page, keeping its own line breaks. */
export function wrapMessage(message: string): string[] {
  const lines: string[] = [];
  for (const paragraph of message.split("\n")) {
    let line = "";
    for (const word of paragraph.split(" ").filter((w) => w.length > 0)) {
      if (word.length > MESSAGE_COLUMNS) throw new Error(`"${word}" is wider than the page`);
      if (line.length === 0) line = word;
      else if (line.length + 1 + word.length <= MESSAGE_COLUMNS) line += ` ${word}`;
      else {
        lines.push(line);
        line = word;
      }
    }
    lines.push(line);
  }
  while (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

/** The board as runs: each byte is (run - 1) << 5 | tile id, 31 for empty. */
export function encodeCells(cells: readonly number[]): number[] {
  if (cells.length !== CELLS) throw new Error(`a board has ${String(CELLS)} cells`);
  const codes = cells.map((id) => {
    if (id === -1) return EMPTY_CODE;
    if (!Number.isInteger(id) || id < 1 || id > 27)
      throw new Error(`tile ${String(id)} on a board`);
    return id;
  });
  const out: number[] = [];
  let i = 0;
  while (i < codes.length) {
    const code = codes[i] ?? EMPTY_CODE;
    let run = 1;
    while (run < MAX_RUN && codes[i + run] === code) run++;
    out.push(((run - 1) << 5) | code);
    i += run;
  }
  return out;
}

/** A line of text as ca65 operands: strings, with `"` as a character constant. */
function textOperands(line: string): string {
  if (!FONT.test(line)) throw new Error(`"${line}" uses a character the font lacks`);
  const parts = line.split('"').map((piece) => (piece.length > 0 ? `"${piece}"` : ""));
  const operands: string[] = [];
  parts.forEach((piece, k) => {
    if (k > 0) operands.push(`'"'`);
    if (piece.length > 0) operands.push(piece);
  });
  return operands.join(", ");
}

const hex = (n: number): string => `$${n.toString(16).toUpperCase().padStart(2, "0")}`;
const word = (n: number): string => {
  if (!Number.isInteger(n) || n < 0 || n > 0xffff) throw new Error(`${String(n)} is not a word`);
  return String(n);
};

/** One level's record and its size in bytes. */
function levelRecord(level: Level, label: string): { lines: string[]; size: number } {
  const lines = [
    `${label}:                ; ${String(level.world)}-${String(level.level)}`,
    `    .byte ${String(level.bottomShooterSize)}, ${String(level.rightShooterSize)}  ; bar sizes`,
    `    .word ${word(msToTicks(level.lairDelayMs))}       ; lair delay, ticks`,
    `    .word ${word(Math.max(1, level.roscoPeriodMs))}       ; trip, ms`,
    `    .word ${word(Math.max(1, msToTicks(Math.max(1, level.roscoPeriodMs))))}       ; trip, ticks`,
    `    .word ${word(msToTicks(level.roscoSpeedUpIntervalMs))}       ; speed-up interval, ticks`,
    `    .byte ${String(level.roscoStealAmount)}, ${String(level.roscoSpeedUpPercent)}  ; dollars stolen, speed-up %`,
    `    .word ${word(level.timeToBeat)}       ; seconds to beat`,
  ];
  let size = 2 + 2 + 2 + 2 + 2 + 2 + 2;
  const runs = encodeCells(level.cells);
  for (let i = 0; i < runs.length; i += 16) {
    lines.push(
      `    .byte ${runs
        .slice(i, i + 16)
        .map(hex)
        .join(", ")}`,
    );
  }
  size += runs.length;
  const text = wrapMessage(level.message);
  if (text.length > MESSAGE_ROWS) {
    throw new Error(
      `${String(level.world)}-${String(level.level)}'s message needs ${String(text.length)} lines`,
    );
  }
  for (const line of text) {
    lines.push(
      line.length > 0 ? `    .byte ${textOperands(line)}, LINE_END` : "    .byte LINE_END",
    );
    size += line.length + 1;
  }
  lines.push("    .byte TEXT_END");
  size += 1;
  return { lines, size };
}

/** The levels the ROM plays: every one that is not a placeholder, in order. */
export function playable(levels: readonly Level[]): Level[] {
  return levels
    .filter((l) => !l.placeholder)
    .sort((a, b) => a.world - b.world || a.level - b.level);
}

/** `levels.s`: the level records in their banks and the tables that find them. */
export function levelsAsm(all: readonly Level[]): string {
  const levels = playable(all);
  const worlds = [...new Set(levels.map((l) => l.world))];
  const banks: string[][] = [[]];
  const placed: { bank: number; label: string }[] = [];
  let used = 0;
  levels.forEach((level, i) => {
    const label = `level_${String(i)}`;
    const { lines, size } = levelRecord(level, label);
    if (used + size > BANK_SIZE) {
      banks.push([]);
      used = 0;
    }
    used += size;
    banks[banks.length - 1]?.push(...lines);
    placed.push({ bank: banks.length - 1, label });
  });

  const out = [
    "; Shooterland's levels, generated by web/src/games/shooterland/levels.ts from",
    "; the shooterland package's levels.json. Do not edit: change the generator and",
    "; run `pnpm vitest -u src/games/shooterland` in web/.",
    ";",
    "; A record: bar sizes, Rosco's timings (ticks are 60ths of a second), the",
    "; seconds to beat, the board as runs ((run - 1) << 5 | tile id, 31 empty), then",
    "; the intro message, wrapped, each line ending in LINE_END and the whole in",
    "; TEXT_END.",
    "",
    `LEVEL_COUNT = ${String(levels.length)}`,
    `WORLD_COUNT = ${String(worlds.length)}`,
    `LEVEL_BANK_COUNT = ${String(banks.length)}`,
    "",
    '.segment "RODATA"',
    "; Per level: the program bank its record is in, and its address there.",
    `level_bank: .byte ${placed.map((p) => String(p.bank)).join(", ")}`,
    `level_lo:   .lobytes ${placed.map((p) => p.label).join(", ")}`,
    `level_hi:   .hibytes ${placed.map((p) => p.label).join(", ")}`,
    "; Per level: the seconds to beat for its star (for the map and the file screen).",
    `level_ttb_lo: .lobytes ${levels.map((l) => word(l.timeToBeat)).join(", ")}`,
    `level_ttb_hi: .hibytes ${levels.map((l) => word(l.timeToBeat)).join(", ")}`,
    "; Per world: its first level's number and how many levels it has.",
    `world_first: .byte ${worlds.map((w) => String(levels.findIndex((l) => l.world === w))).join(", ")}`,
    `world_size:  .byte ${worlds.map((w) => String(levels.filter((l) => l.world === w).length)).join(", ")}`,
    "; Milliseconds where (3 ms + 25) / 50 is one tick more than the simulation's",
    "; rounding (an exact half that its floating point rounds down), ascending.",
    `ROUND_DOWN_COUNT = ${String(roundDownExceptions().length)}`,
    `round_down_lo: .lobytes ${roundDownExceptions().map(String).join(", ")}`,
    `round_down_hi: .hibytes ${roundDownExceptions().map(String).join(", ")}`,
  ];
  banks.forEach((lines, bank) => {
    out.push("", `.segment "LEVELS${String(bank)}"`, ...lines);
  });
  return `${out.join("\n")}\n`;
}

const isNumber = (v: unknown): v is number => typeof v === "number";

/** Reads `levels.json`, checking every field the ROM uses. */
export function parseLevels(json: unknown): Level[] {
  if (!Array.isArray(json)) throw new Error("levels.json is not a list");
  return json.map((entry: unknown, i): Level => {
    if (typeof entry !== "object" || entry === null)
      throw new Error(`level ${String(i)} is not an object`);
    const get = (key: string): unknown => (entry as Record<string, unknown>)[key];
    const num = (key: string): number => {
      const v = get(key);
      if (!isNumber(v)) throw new Error(`level ${String(i)} has no number ${key}`);
      return v;
    };
    const cells = get("cells");
    const message = get("message");
    const placeholder = get("placeholder");
    if (!Array.isArray(cells) || !cells.every(isNumber))
      throw new Error(`level ${String(i)} has no cells`);
    if (typeof message !== "string" || typeof placeholder !== "boolean") {
      throw new Error(`level ${String(i)} has no message or placeholder flag`);
    }
    return {
      world: num("world"),
      level: num("level"),
      bottomShooterSize: num("bottomShooterSize"),
      rightShooterSize: num("rightShooterSize"),
      lairDelayMs: num("lairDelayMs"),
      roscoPeriodMs: num("roscoPeriodMs"),
      roscoStealAmount: num("roscoStealAmount"),
      cells,
      roscoSpeedUpPercent: num("roscoSpeedUpPercent"),
      roscoSpeedUpIntervalMs: num("roscoSpeedUpIntervalMs"),
      message,
      timeToBeat: num("timeToBeat"),
      placeholder,
    };
  });
}
