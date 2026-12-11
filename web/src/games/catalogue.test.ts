import { existsSync } from "node:fs";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { IDBFactory } from "fake-indexeddb";
import { beforeAll, describe, expect, it } from "vitest";
import { directAssembler } from "../assembler/assembler";
import type { Toolchain } from "../assembler/toolchain";
import type { EmulatorModule } from "../emulator";
import { indexedDbStore } from "../project/browser-store";
import { Session } from "../session";
import { loadTestToolchain } from "../test/cc65";
import { FakePlatform } from "../test/platform";
import { loadTestModule } from "../test/wasm";
import { Workbench } from "../workbench";
import { type BuiltinGame, GAMES, catalogue, gameFiles, parseManifest } from "./catalogue";

let wasm: EmulatorModule;
let toolchain: Toolchain;

beforeAll(async () => {
  [wasm, toolchain] = await Promise.all([loadTestModule(), loadTestToolchain()]);
});

/** The repository's games folder; Vitest runs in web/. */
const GAMES_FOLDER = join(process.cwd(), "..", "games");
/** Frames each game runs: two seconds. */
const FRAMES = 120;
/** What a game folder holds that its project is built from. */
const PROJECT_FILE = /\.(s|inc|cfg|chr|nam)$/;

const MANIFEST = JSON.stringify({ title: "Shooter", description: "Shoot.", controls: "A fires." });

describe("parseManifest", () => {
  it("reads a game's title, description and controls", () => {
    expect(parseManifest(MANIFEST)).toEqual({
      title: "Shooter",
      description: "Shoot.",
      controls: "A fires.",
    });
  });

  it("refuses a manifest missing any of them", () => {
    expect(() => parseManifest(JSON.stringify({ title: "Shooter" }))).toThrow(/needs a title/);
    expect(() => parseManifest("[]")).toThrow(/needs a title/);
  });
});

describe("catalogue", () => {
  it("gathers each game's manifest, screenshot and files by folder", () => {
    const games = catalogue(
      {
        "../games/zap/game.json": MANIFEST,
        "../games/ant/game.json": MANIFEST.replace("Shooter", "Ants"),
      },
      { "../games/zap/screenshot.png": "/zap.png" },
      {
        "../games/zap/zap.s": "/zap.s",
        "../games/zap/zap.cfg": "/zap.cfg",
        "../games/ant/ant.s": "/ant.s",
      },
    );
    expect(games.map((game) => [game.id, game.title, game.screenshot])).toEqual([
      ["ant", "Ants", undefined],
      ["zap", "Shooter", "/zap.png"],
    ]);
    expect(games[1]?.files).toEqual([
      { path: "zap/zap.cfg", url: "/zap.cfg" },
      { path: "zap/zap.s", url: "/zap.s" },
    ]);
  });
});

describe("the games made here", () => {
  it("are bundled with every file their folders build from", async () => {
    const folders = (await readdir(GAMES_FOLDER, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    expect(GAMES.map((game) => game.id).sort()).toEqual(folders);
    for (const game of GAMES) {
      const names = (await readdir(join(GAMES_FOLDER, game.id)))
        .filter((name) => PROJECT_FILE.test(name))
        .sort((a, b) => a.localeCompare(b)); // as the catalogue orders them
      expect(game.files.map((file) => file.path)).toEqual(
        names.map((name) => `${game.id}/${name}`),
      );
      expect(game.screenshot, game.id).toBeDefined();
    }
  });

  // Assembling a game and running traced frames takes seconds, more with
  // the other test files running beside it.
  it("build here and run", { timeout: 30_000 }, async () => {
    for (const game of GAMES) {
      // The files from disk, where the app would fetch them.
      const local: BuiltinGame = {
        ...game,
        files: game.files.map((file) => ({
          path: file.path,
          url: join(GAMES_FOLDER, file.path),
        })),
      };
      const files = await gameFiles(local, async (path) => new Uint8Array(await readFile(path)));
      const platform = new FakePlatform();
      const session = new Session(wasm, platform);
      const workbench = new Workbench(
        session,
        directAssembler(toolchain),
        indexedDbStore(new IDBFactory()),
      );
      await workbench.open(files);
      const { project, status, result } = workbench.getState();
      expect(project?.name, game.id).toBe(game.id);
      expect(result?.diagnostics, game.id).toEqual([]);
      expect(status, game.id).toBe("built");

      let time = 0;
      for (let frame = 0; frame < FRAMES; frame++) {
        platform.refresh(time);
        time += 1000 / 60;
      }
      expect(session.getState(), game.id).toMatchObject({ status: "running", error: undefined });
      expect(session.getState().snapshot?.frame, game.id).toBe(FRAMES);

      // The same bytes as scripts/build-games.sh makes with the native tools.
      const native = join(process.cwd(), "..", "tests", "roms", "games", game.id);
      const romName = result?.romName ?? "";
      if (existsSync(join(native, romName))) {
        expect(result?.rom, game.id).toEqual(new Uint8Array(await readFile(join(native, romName))));
      }
      session.dispose();
    }
  });
});
