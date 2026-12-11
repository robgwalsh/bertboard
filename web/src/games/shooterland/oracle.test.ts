// The NES port's rules against the shooterland package's simulation: the
// ROM plays a level with scripted button presses, and every tick the
// package's GameSession is given the command the ROM's sim was given (the
// cmd_* bytes) and must end in the same state: the board, the destroy
// animations, the lanes' ammunition, the shots in flight, the money, Rosco
// and the outcome. The ROM keeps its sim state in the cartridge's
// battery-backed RAM, which the emulator gives the test as save RAM; label
// addresses come from ld65's debug file.

import { readFile, readdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import {
  GameSession,
  TileId,
  computeStats,
  countGroup,
  levelIndex,
  newSave,
  isRamp,
  isThingie,
  playableLevels,
  type Command,
  type LevelData,
} from "shooterland/core";
import { beforeAll, describe, expect, it } from "vitest";
import { build, type Toolchain } from "../../assembler/toolchain";
import { ControllerPort, type Emulator, type EmulatorModule } from "../../emulator";
import { Button } from "../../input/buttons";
import { projectFromFiles } from "../../project/project";
import { loadTestToolchain } from "../../test/cc65";
import { loadTestModule } from "../../test/wasm";

const require = createRequire(import.meta.url);
const GAME_FOLDER = join(process.cwd(), "..", "games", "shooterland");
const SAVE_RAM = 0x6000;

interface Rom {
  readonly bytes: Uint8Array;
  readonly labels: ReadonlyMap<string, number>;
}

let wasm: EmulatorModule;
let rom: Rom;
let levels: LevelData[];

/** The labels of ld65's debug file: `sym` lines of labels (not constants). */
function labelsOf(debugInfo: string): Map<string, number> {
  const labels = new Map<string, number>();
  for (const line of debugInfo.split("\n")) {
    if (!line.startsWith("sym\t") || !line.trimEnd().endsWith("type=lab")) continue;
    const name = /name="([^"]+)"/.exec(line)?.[1];
    const value = /val=0x([0-9A-Fa-f]+)/.exec(line)?.[1];
    if (name !== undefined && value !== undefined) labels.set(name, parseInt(value, 16));
  }
  return labels;
}

async function buildRom(toolchain: Toolchain): Promise<Rom> {
  const names = (await readdir(GAME_FOLDER)).filter((n) => /\.(s|inc|cfg|chr|nam)$/.test(n));
  const files = await Promise.all(
    names.map(async (name) => ({
      path: `shooterland/${name}`,
      data: new Uint8Array(await readFile(join(GAME_FOLDER, name))),
    })),
  );
  const result = build(toolchain, projectFromFiles("shooterland", files));
  if (!result.rom || result.debugInfo === undefined) throw new Error(result.log);
  return { bytes: result.rom, labels: labelsOf(result.debugInfo) };
}

beforeAll(async () => {
  const [module, toolchain] = await Promise.all([loadTestModule(), loadTestToolchain()]);
  wasm = module;
  rom = await buildRom(toolchain);
  const path = require.resolve("shooterland/assets/levels/levels.json");
  levels = playableLevels(JSON.parse(await readFile(path, "utf8")) as LevelData[]);
}, 60_000);

function address(name: string): number {
  const value = rom.labels.get(name);
  if (value === undefined) throw new Error(`no label ${name}`);
  return value;
}

/** The ROM's battery-backed RAM, read by label. */
class Ram {
  constructor(private readonly bytes: Uint8Array) {}

  byte(name: string, index = 0): number {
    const value = this.bytes[address(name) - SAVE_RAM + index];
    if (value === undefined) throw new Error(`${name} is outside save RAM`);
    return value;
  }

  word(name: string, index = 0): number {
    return this.byte(name, index) | (this.byte(name, index + 1) << 8);
  }

  signed(name: string): number {
    const w = this.word(name);
    return w >= 0x8000 ? w - 0x10000 : w;
  }

  signedByte(name: string): number {
    const b = this.byte(name);
    return b >= 0x80 ? b - 0x100 : b;
  }

  bytesOf(name: string, count: number): number[] {
    return Array.from({ length: count }, (_, i) => this.byte(name, i));
  }
}

/** What a save file holds (save.s), as the package's SaveData counts it. */
interface File {
  /** The map's place: a level's index among the playable levels. */
  readonly at: number;
  /** Each level's best time in seconds, 0 for not cleared. */
  readonly best: readonly number[];
  readonly wins: number;
  readonly losses: number;
  readonly shots: number;
  readonly combos: number;
  readonly pieces: number;
  readonly seconds: number;
}

/** A battery image with `file` as file 1 (the others are left to the ROM to start afresh). */
function saveImageOf(file: File): Uint8Array {
  const image = new Uint8Array(0x2000);
  const save = address("save");
  const size = address("save_checksum") - save;
  const bytes = new Uint8Array(size + 1);
  const put = (name: string, values: readonly number[]): void => {
    bytes.set(values, address(name) - save);
  };
  const counter = (value: number): number[] => [value & 0xff, (value >> 8) & 0xff, value >> 16];
  put("save_signature", Array.from(new TextEncoder().encode("SHOOTER")));
  put("save_version", [1]);
  const level = levels[file.at];
  if (!level) throw new Error(`no level ${String(file.at)}`);
  const first = levels.findIndex((l) => l.world === level.world);
  put("save_world", [level.world - 1]);
  put("save_level", [file.at - first]);
  put("save_wins", counter(file.wins));
  put("save_losses", counter(file.losses));
  put("save_shots", counter(file.shots));
  put("save_combos", counter(file.combos));
  put("save_pieces", counter(file.pieces));
  put("save_seconds", counter(file.seconds));
  put(
    "save_best",
    file.best.flatMap((t) => [t & 0xff, t >> 8]),
  );
  let sum = 0x5a;
  for (let i = 0; i < size; i++) sum = (sum + (bytes[i] ?? 0)) & 0xff;
  bytes[size] = sum;
  image.set(bytes, address("save_files") - SAVE_RAM);
  return image;
}

/** A save image whose file 1 has every level cleared within its time and the map at `level`. */
function saveImage(level: number): Uint8Array {
  return saveImageOf({
    at: level,
    best: levels.map(() => 1),
    wins: 0,
    losses: 0,
    shots: 0,
    combos: 0,
    pieces: 0,
    seconds: 0,
  });
}

/** Runs frames of the ROM, each with the buttons held that frame. */
class Console {
  readonly emulator: Emulator;
  frame = 0;

  constructor(saveRam: Uint8Array) {
    this.emulator = wasm.start(rom.bytes);
    this.emulator.loadSaveRam(saveRam);
  }

  run(buttons: number): Ram {
    this.emulator.setButtons(ControllerPort.One, buttons);
    this.emulator.runFrame();
    this.frame++;
    const bytes = this.emulator.saveRam();
    if (!bytes) throw new Error("no save RAM");
    return new Ram(bytes);
  }

  /** Runs `frames` frames with nothing held, then one with `buttons`. */
  press(buttons: number, frames = 20): Ram {
    for (let i = 0; i < frames; i++) this.run(0);
    return this.run(buttons);
  }
}

/** The command the ROM's sim was given this tick, as the package's commands. */
function commandsOf(ram: Ram): Command[] {
  // Both sims ignore the aim while the store is open, before the action.
  const commands: Command[] = [
    { t: "aim", bottom: ram.signedByte("cmd_bottom"), right: ram.signedByte("cmd_right") },
  ];
  switch (ram.byte("cmd_action")) {
    case 1:
      commands.push({ t: "fire" });
      break;
    case 2:
      commands.push({ t: "openStore" });
      break;
    case 3:
      commands.push({ t: "closeStore" });
      break;
    case 4:
      commands.push({
        t: "buy",
        item: ram.byte("cmd_item") as Extract<Command, { t: "buy" }>["item"],
        shooter: ram.byte("cmd_bar") === 0 ? "bottom" : "right",
        lane: ram.byte("cmd_lane"),
        quantity: ram.byte("cmd_quantity"),
      });
      break;
    default:
      break;
  }
  return commands;
}

const STATUS = { playing: 0, won: 1, lost: 2 } as const;
const DIRECTION = { up: 0, down: 1, left: 2, right: 3 } as const;
const DESTROY = { blast: 3, destroyed: 4, pop: 8 } as const;
const GRID = 13;

/** The state both simulations hold, in the ROM's terms. */
function packageState(session: GameSession): unknown {
  const cells = Array.from(session.grid.cells, (v) => v & 0xff);
  const dying = cells.map((_, i) => {
    const d = session.dying(i % GRID, Math.floor(i / GRID));
    return d ? [DESTROY[d.kind], d.total - d.elapsed] : [0, 0];
  });
  const lanes = [session.shooters.bottom, session.shooters.right].flatMap((s) =>
    s.lanes.map((l) => [l.loaded & 0xff, l.next & 0xff]),
  );
  const rosco = session.rosco.hashInputs;
  return {
    cells,
    dying,
    lanes,
    bars: [session.shooters.bottom.lane, session.shooters.right.lane],
    shots: session.inFlight.map((p) => [
      p.col & 0xff,
      p.row & 0xff,
      p.ammo & 0xff,
      DIRECTION[p.dir],
    ]),
    money: session.money,
    status: STATUS[session.status],
    storeOpen: session.storeOpen ? 1 : 0,
    rosco: { emerged: rosco[0], periodMs: rosco[1], periodTicks: rosco[2] },
    seconds: session.elapsedSeconds,
  };
}

function romState(ram: Ram): unknown {
  const cells = ram.bytesOf("board", GRID * GRID);
  const ticksLeft = ram.bytesOf("dying_ticks", GRID * GRID);
  const codes = ram.bytesOf("dying_code", GRID * GRID);
  const lanes: number[][] = [];
  for (const [bar, first] of [
    [0, 0],
    [1, 3],
  ] as const) {
    for (let i = 0; i < ram.byte("bar_size", bar); i++) {
      const lane = first + i;
      const length = ram.byte("queue_length", lane);
      const at = (k: number): number => (k < length ? ram.byte("queue", lane * 32 + k) : 0xff);
      lanes.push([at(0), at(1)]);
    }
  }
  const shots: number[][] = [];
  for (let s = 0; s < ram.byte("shot_slots"); s++) {
    if (ram.byte("shot_live", s) === 0) continue;
    shots.push([
      ram.byte("shot_col", s),
      ram.byte("shot_row", s),
      ram.byte("shot_ammo", s),
      ram.byte("shot_dir", s),
    ]);
  }
  return {
    cells,
    dying: cells.map((_, i) => {
      const left = ticksLeft[i] ?? 0;
      return left > 0 ? [codes[i] ?? 0, left] : [0, 0];
    }),
    lanes,
    bars: [ram.byte("bar_lane"), ram.byte("bar_lane", 1)],
    shots,
    money: ram.signed("money"),
    status: ram.byte("status"),
    storeOpen: ram.byte("store_open"),
    rosco: {
      emerged: ram.byte("rosco_emerged"),
      periodMs: ram.word("period_ms"),
      periodTicks: ram.word("period_ticks"),
    },
    seconds: ram.word("seconds"),
  };
}

function ticksOf(ram: Ram): number {
  return ram.word("ticks") | (ram.byte("ticks", 2) << 16);
}

/** A small seeded generator for the button script (xorshift32). */
function scriptRandom(seed: number): () => number {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13;
    x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5;
    x >>>= 0;
    return x / 0x1_0000_0000;
  };
}

/**
 * Buttons for a frame: mostly moving and firing, sometimes the store; in the
 * store, mostly choosing and buying.
 */
function scriptButtons(random: () => number, storeOpen: boolean): number {
  const r = random();
  if (storeOpen) {
    if (r < 0.15) return Button.A;
    if (r < 0.18) return Button.B;
    if (r < 0.3)
      return [Button.Up, Button.Down, Button.Left, Button.Right][Math.floor(random() * 4)] ?? 0;
    return 0;
  }
  if (r < 0.08) return Button.A;
  if (r < 0.1) return Button.B;
  if (r < 0.13)
    return [Button.Up, Button.Down, Button.Left, Button.Right][Math.floor(random() * 4)] ?? 0;
  if (r < 0.14) return Button.A | Button.Down;
  return 0;
}

/** Picks a frame's buttons from what the game shows. */
type Player = (session: GameSession, ram: Ram) => number;

/** A seeded button masher, store-minded while the store is open. */
function masher(seed: number): Player {
  const random = scriptRandom(seed);
  return (session) => scriptButtons(random, session.storeOpen);
}

const DIRECTIONS = [Button.Up, Button.Down, Button.Left, Button.Right] as const;
/** The store's items the bot buys: weights, the bomb, the ramps (not the copy). */
const STORE_ITEMS = 8;

/**
 * A player that makes money: it moves the cursor where the loaded thingies
 * land beside their own kind, fires, and spends what it earns in the store
 * on weights, bombs and ramps. It reads the board from the package's
 * session, which the test keeps equal to the ROM's.
 */
function bot(seed: number): Player {
  const random = scriptRandom(seed);
  const plan: number[] = [];
  return (session, ram) => {
    const planned = plan.shift();
    if (planned !== undefined) return planned;
    if (session.storeOpen) {
      plan.push(0);
      return Button.B; // the purchase failed: leave
    }
    if (session.inFlight.length > 0) return 0;
    if (session.money >= 4 && random() < 0.3) {
      plan.push(0);
      for (let k = Math.floor(random() * STORE_ITEMS); k > 0; k--) plan.push(Button.Down, 0);
      plan.push(Button.A, 0, Button.A, 0, 0);
      return Button.B;
    }
    if (random() < 0.05) return DIRECTIONS[Math.floor(random() * 4)] ?? 0;
    const target = [bestLine(session, "bottom", random), bestLine(session, "right", random)];
    const cursor = [
      ram.signedByte("cmd_bottom") + ((session.shooters.bottom.size - 1) >> 1),
      ram.signedByte("cmd_right") + ((session.shooters.right.size - 1) >> 1),
    ];
    const [col = 0, row = 0] = cursor;
    const [toCol = 0, toRow = 0] = target;
    plan.push(0);
    if (col < toCol) return Button.Right;
    if (col > toCol) return Button.Left;
    if (row < toRow) return Button.Down;
    if (row > toRow) return Button.Up;
    return Button.A;
  };
}

/** The cursor line (column for Mary, row for Poindexter) where the bar's loaded thingies do best. */
function bestLine(session: GameSession, side: "bottom" | "right", random: () => number): number {
  const shooter = session.shooters[side];
  let best = 0;
  let bestScore = -1;
  for (let cursor = 0; cursor < GRID; cursor++) {
    const first = Math.max(0, Math.min(GRID - shooter.size, cursor - ((shooter.size - 1) >> 1)));
    let score = random() / 2;
    shooter.lanes.forEach((lane, i) => {
      score += landingScore(session, side, first + i, lane.loaded);
    });
    if (score > bestScore) {
      bestScore = score;
      best = cursor;
    }
  }
  return best;
}

/** How good a thingy fired along a line is: the size of the group it lands in, much more for a combo. */
function landingScore(
  session: GameSession,
  side: "bottom" | "right",
  line: number,
  item: number,
): number {
  if (!isThingie(item)) return 0;
  const at = (k: number): [number, number] => (side === "bottom" ? [line, k] : [k, line]);
  const free = (k: number): boolean => {
    const [c, r] = at(k);
    return session.get(c, r) === TileId.Empty || session.isDying(c, r);
  };
  let k = GRID - 1;
  while (k >= 0 && free(k)) k--;
  if (k < 0 || k === GRID - 1) return 0; // nothing to stop at, or no way in
  const [stopCol, stopRow] = at(k);
  if (isRamp(session.get(stopCol, stopRow))) return 0;
  const [col, row] = at(k + 1);
  const view = {
    get: (c: number, r: number): number => (c === col && r === row ? item : session.get(c, r)),
    isDying: (c: number, r: number): boolean => !(c === col && r === row) && session.isDying(c, r),
  };
  const size = countGroup(view, col, row, item, false);
  return size >= 3 ? size * 10 : size;
}

interface Played {
  readonly status: string;
  readonly ticks: number;
  readonly combos: number;
  readonly bought: number;
}

/**
 * Plays level `index` (of the playable levels) for up to `frames` frames,
 * `player` pressing the buttons, checking the two simulations agree after
 * every tick. Returns how it went.
 */
function playInLockstep(index: number, frames: number, player: Player): Played {
  const level = levels[index];
  if (!level) throw new Error(`no level ${String(index)}`);
  const game = new Console(saveImage(index));
  game.press(Button.Start, 30); // the logo
  game.press(Button.Start); // the title
  game.press(Button.A); // file 1, to the map at the level
  game.press(Button.A); // the level's intro
  // Play: the screen is drawn with rendering off over a few frames, then
  // the sim ticks once a frame.
  let ram = game.press(Button.A);
  for (let wait = 0; ticksOf(ram) === 0; wait++) {
    expect(wait, `${level.id} starts`).toBeLessThan(30);
    ram = game.run(0);
  }
  const seed32 =
    ram.byte("level_seed") |
    (ram.byte("level_seed", 1) << 8) |
    (ram.byte("level_seed", 2) << 16) |
    (ram.byte("level_seed", 3) << 24);
  const session = new GameSession(level, seed32 >>> 0);
  session.tick(commandsOf(ram));
  expect(romState(ram), `${level.id} after tick 1`).toEqual(packageState(session));
  let ticks = 1;
  let bought = 0;
  for (let f = 0; f < frames && session.status === "playing"; f++) {
    ram = game.run(player(session, ram));
    expect(ram.byte("loop_idle"), `${level.id}: tick ${String(ticks + 1)} fits its frame`).toBe(1);
    const now = ticksOf(ram);
    if (now === ticks) continue; // paused
    expect(now, `${level.id}: one tick a frame`).toBe(ticks + 1);
    ticks = now;
    const events = session.tick(commandsOf(ram));
    bought += events.filter((e) => e.t === "bought").length;
    expect(romState(ram), `${level.id} after tick ${String(ticks)}`).toEqual(packageState(session));
  }
  return { status: session.status, ticks, combos: session.stats.combos, bought };
}

/**
 * Levels that between them hold every kind of piece: the first level with
 * each tile id, and the first with each size of bar.
 */
function featureLevels(): number[] {
  const chosen = new Set<number>();
  for (let id = 1; id <= 27; id++) {
    const i = levels.findIndex((l) => l.cells.includes(id));
    if (i >= 0) chosen.add(i);
  }
  for (let size = 1; size <= 3; size++) {
    chosen.add(levels.findIndex((l) => l.bottomShooterSize === size));
    chosen.add(levels.findIndex((l) => l.rightShooterSize === size));
  }
  chosen.delete(-1);
  return [...chosen].sort((a, b) => a - b);
}

describe("the NES port's rules", () => {
  it(
    "play level 1-1 as the package's simulation does, to a button masher",
    { timeout: 120_000 },
    () => {
      expect(playInLockstep(0, 3000, masher(1)).ticks).toBeGreaterThan(1000);
    },
  );

  it(
    "play every kind of piece as the package does, to a bot that uses the store",
    { timeout: 600_000 },
    () => {
      let combos = 0;
      let bought = 0;
      for (const index of featureLevels().slice(1)) {
        const played = playInLockstep(index, 1000, bot(index + 1));
        combos += played.combos;
        bought += played.bought;
      }
      expect(combos).toBeGreaterThan(0);
      expect(bought).toBeGreaterThan(0);
    },
  );

  it("win level 1-1 as the package does, the bot playing", { timeout: 120_000 }, () => {
    expect(playInLockstep(0, 2000, bot(1)).status).toBe("won");
  });
});

/** The font's tiles (text.s's charmap), as the characters they show. */
const FONT_TILES = new Map<number, string>([
  [0, " "],
  ...Array.from({ length: 26 }, (_, i): [number, string] => [
    0x80 + i,
    String.fromCharCode(65 + i),
  ]),
  ...Array.from({ length: 26 }, (_, i): [number, string] => [
    0x9a + i,
    String.fromCharCode(97 + i),
  ]),
  ...Array.from({ length: 10 }, (_, i): [number, string] => [0xb4 + i, String(i)]),
  ...Array.from("!\"$'(),-.:?/", (c, i): [number, string] => [0xbe + i, c]),
  [0xd8, "%"],
  [0xd9, "+"],
]);

/** The text on row `row` of nametable 0, trimmed. */
function screenLine(game: Console, row: number): string {
  const tiles = game.emulator.snapshot().chips.nametables.slice(row * 32, row * 32 + 32);
  return Array.from(tiles, (t) => FONT_TILES.get(t) ?? "?")
    .join("")
    .trim();
}

/** The stats page's lines and the file screen's line for `file`, by the package's computeStats. */
function expectedStats(file: File): { page: string[]; files: string } {
  const data = newSave();
  const level = levels[file.at];
  if (!level) throw new Error(`no level ${String(file.at)}`);
  data.world = level.world;
  data.level = level.level;
  file.best.forEach((time, i) => {
    const l = levels[i];
    if (l) data.bestTimes[levelIndex(l.world, l.level)] = time;
  });
  data.wins = file.wins;
  data.losses = file.losses;
  data.shots = file.shots;
  data.combos = file.combos;
  data.comboPieces = file.pieces;
  data.secondsPlayed = file.seconds;
  const stats = computeStats(data, levels);
  const fixed = (value: number | null, digits: number): string =>
    value === null ? "N/A" : value.toFixed(digits);
  const hours = Math.floor(file.seconds / 3600);
  const minutes = Math.floor((file.seconds % 3600) / 60);
  return {
    page: [
      `Record: ${String(file.wins)}-${String(file.losses)}`,
      `Win percentage: ${stats.winPercent === null ? "N/A" : `${String(stats.winPercent)}%`}`,
      `Stars: ${String(stats.stars)}`,
      `Time played: ${String(hours)}h ${String(minutes)}m ${String(file.seconds % 60)}s`,
      `Average combo: ${fixed(stats.averageComboSize, 3)}`,
      `Shots per combo: ${fixed(stats.shotsPerCombo, 3)}`,
      `Shots: ${String(file.shots)}`,
      `SL Rating: ${fixed(stats.slRating, 1)}`,
    ],
    files: `${String(stats.stars)} stars, ${String(stats.completePercent)}% complete`,
  };
}

/** Rows of the stats page's lines (screens.s), and of file 1's on the file screen. */
const STATS_ROWS = [6, 8, 10, 12, 14, 16, 18, 20];
const FILE_ONE_ROW = 8;

describe("the NES port's statistics", () => {
  it("are the package's computeStats", { timeout: 60_000 }, () => {
    const cleared = (count: number, over = 0): number[] =>
      levels.map((l, i) => (i < count ? l.timeToBeat + (i === count - 1 ? over : 0) : 0));
    const files: File[] = [
      {
        at: 8,
        best: cleared(8, 1),
        wins: 3,
        losses: 2,
        shots: 50,
        combos: 12,
        pieces: 41,
        seconds: 3725,
      },
      {
        at: 79,
        best: cleared(79),
        wins: 120,
        losses: 31,
        shots: 2000,
        combos: 700,
        pieces: 2650,
        seconds: 99_999,
      },
      { at: 0, best: cleared(0), wins: 0, losses: 0, shots: 0, combos: 0, pieces: 0, seconds: 0 },
      {
        at: 3,
        best: cleared(3),
        wins: 1,
        losses: 9,
        shots: 300,
        combos: 20,
        pieces: 60,
        seconds: 61,
      },
    ];

    for (const file of files) {
      const expected = expectedStats(file);
      const game = new Console(saveImageOf(file));
      game.press(Button.Start, 30); // the logo
      game.press(Button.Start); // the title
      game.press(0); // (the file screen takes a few frames to draw)
      if (file.wins + file.losses > 0) expect(screenLine(game, FILE_ONE_ROW)).toBe(expected.files);
      game.press(Button.A); // file 1, to the map
      game.press(Button.Start); // the stats
      game.press(0);
      expect(STATS_ROWS.map((row) => screenLine(game, row))).toEqual(expected.page);
    }
  });
});
