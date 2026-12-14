import { describe, expect, it } from "vitest";
import type { OpenedFile } from "../files";
import type { BuiltinGame } from "../games/catalogue";
import { romKey } from "../saves";
import { STATE_PICTURE_HEIGHT, STATE_PICTURE_WIDTH } from "../states";
import { FakeRunner, MemoryLibraryStore } from "../test/library";
import { MemoryStateStore } from "../test/platform";
import { Library } from "./store";

function opened(path: string, contents: Uint8Array<ArrayBuffer> | string): OpenedFile {
  const file = new File([contents], path.slice(path.lastIndexOf("/") + 1));
  return { file, path, size: file.size };
}

const ROM = Uint8Array.from([0x4e, 0x45, 0x53, 0x1a, 1]);

/** A library over `store`, with `games` made here, that records what it opens and fetches. */
function setUp(store = new MemoryLibraryStore(), games: readonly BuiltinGame[] = []) {
  const fetched: string[] = [];
  const runner = new FakeRunner();
  const states = new MemoryStateStore();
  const clock = { now: 42 };
  const library = new Library({
    games,
    store,
    states,
    runner,
    now: () => clock.now,
    load: (url) => {
      fetched.push(url);
      if (url.endsWith("missing")) {
        return Promise.reject(new Error("404 Not Found"));
      }
      return Promise.resolve(new TextEncoder().encode(url));
    },
  });
  return { library, store, states, runner, clock, openedPaths: runner.opened, fetched };
}

/** Keeps a state of the ROM `key` in `states`, saved at `savedAt`. */
async function saveState(states: MemoryStateStore, key: string, savedAt: number): Promise<void> {
  states.now = savedAt;
  await states.save(key, {
    romName: "game.nes",
    state: new Uint8Array(1),
    frame: 7,
    picture: new Uint8ClampedArray(STATE_PICTURE_WIDTH * STATE_PICTURE_HEIGHT * 4),
  });
}

/** A folder that builds as a project. */
const PROJECT = [
  opened("demo/main.s", "main:\n    jmp main\n"),
  opened("demo/nes.cfg", "MEMORY {}\nSEGMENTS {}\n"),
];

const GAME: BuiltinGame = {
  id: "shooter",
  title: "Shooter",
  description: "",
  screenshot: undefined,
  files: [
    { path: "shooter/main.s", url: "/main.s" },
    { path: "shooter/nes.cfg", url: "/nes.cfg" },
  ],
};

describe("Library", () => {
  it("adds, lists by name, and keeps what it adds", async () => {
    const { library, store } = setUp();
    await library.load();
    expect(library.getState()).toMatchObject({ entries: [], loaded: true });
    await library.add([opened("b/zeta.nes", ROM), opened("a/alpha.nes", Uint8Array.of(1))]);
    const { entries, busy, message } = library.getState();
    expect(entries.map((entry) => entry.name)).toEqual(["alpha", "zeta"]);
    expect(entries.every((entry) => entry.kind !== "made" && entry.added === 42)).toBe(true);
    expect(busy).toBe(false);
    expect(message).toBeUndefined();
    expect(store.entries.size).toBe(2);
  });

  it("loads what an earlier visit kept", async () => {
    const store = new MemoryLibraryStore();
    await setUp(store).library.add([opened("game.nes", ROM)]);
    const { library } = setUp(store);
    await library.load();
    expect(library.getState().entries.map((entry) => entry.name)).toEqual(["game"]);
  });

  it("says when there was nothing new to add", async () => {
    const { library } = setUp();
    await library.add([opened("readme.txt", "hello")]);
    expect(library.getState().message).toMatch(/^Nothing to add/);
    await library.add([opened("game.nes", ROM)]);
    await library.add([opened("copy/game.nes", ROM)]);
    expect(library.getState().message).toBe("Those are already in the library.");
    expect(library.getState().entries).toHaveLength(1);
  });

  it("opens and removes entries", async () => {
    const { library, store, openedPaths } = setUp();
    await library.add([opened("roms/game.nes", ROM), opened("roms/game.s", "nop\n")]);
    const [entry] = library.getState().entries;
    await library.open(entry?.id ?? "");
    expect(openedPaths).toEqual([["roms/game.nes", "roms/game.s"]]);
    await library.remove(entry?.id ?? "");
    expect(library.getState().entries).toEqual([]);
    expect(store.entries.size).toBe(0);
  });

  it("keeps when its games were played, across visits, until they are removed", async () => {
    const { library, store, runner, clock } = setUp();
    await library.add([opened("game.nes", ROM)]);
    const key = await romKey(ROM);
    runner.starts = key;
    clock.now = 100;
    await library.open(key);
    expect(library.getState().plays.get(key)).toEqual({ playedAt: 100, rom: key });

    // Played some other way: dropped on the page, or left running.
    clock.now = 200;
    await library.played(key);
    await library.played("a ROM that is not in the library");
    const { library: later } = setUp(store);
    await later.load();
    expect([...later.getState().plays]).toEqual([[key, { playedAt: 200, rom: key }]]);

    await later.remove(key);
    expect(later.getState().plays.size).toBe(0);
    expect(store.played.size).toBe(0);
  });

  it("does not count a game that did not open as played", async () => {
    const { library } = setUp();
    await library.add([opened("game.nes", ROM)]);
    await library.open(await romKey(ROM));
    expect(library.getState().plays.size).toBe(0);
  });

  it("lists a game's saved states, and opens it at one", async () => {
    const { library, states, runner } = setUp();
    const key = await romKey(ROM);
    await saveState(states, key, 50);
    await library.add([opened("game.nes", ROM)]);
    expect(
      library
        .getState()
        .states.get(key)
        ?.map((state) => state.savedAt),
    ).toEqual([50]);
    await saveState(states, key, 60);
    await library.refresh();
    expect(
      library
        .getState()
        .states.get(key)
        ?.map((state) => state.savedAt),
    ).toEqual([60, 50]);

    await library.open(key, 1);
    expect(runner.loaded, "it did not open, so another game may be running").toEqual([]);
    runner.starts = key;
    await library.open(key, 1);
    expect(runner.loaded).toEqual([1]);
  });

  it("finds a project's saved states under the ROM it built", async () => {
    const { library, states, runner } = setUp();
    await library.add(PROJECT);
    const id = library.getState().entries[0]?.id ?? "";
    await saveState(states, "built", 50);
    await library.refresh();
    expect(library.getState().states.size, "it has not been built yet").toBe(0);
    expect(library.romOf(id)).toBeUndefined();

    runner.starts = "built";
    await library.open(id);
    await library.refresh();
    expect(library.romOf(id)).toBe("built");
    expect(library.getState().states.get(id)).toHaveLength(1);

    runner.starts = "built differently";
    await library.open(id, 0);
    expect(runner.loaded, "the state is of another ROM").toEqual([]);
  });

  it("lists the games made here among the user's, and never removes them", async () => {
    const { library } = setUp(new MemoryLibraryStore(), [GAME]);
    const names = () => library.getState().entries.map((entry) => entry.name);
    expect(names(), "before the user's are read").toEqual(["Shooter"]);
    await library.load();
    await library.add([opened("zeta.nes", ROM), opened("alpha.nes", Uint8Array.of(1))]);
    expect(names()).toEqual(["alpha", "Shooter", "zeta"]);
    await library.remove(GAME.id);
    expect(names()).toEqual(["alpha", "Shooter", "zeta"]);
  });

  it("keeps when a game made here was played, and finds its saved states", async () => {
    const store = new MemoryLibraryStore();
    const { library, states, runner } = setUp(store, [GAME]);
    await library.load();
    await saveState(states, "built", 50);
    runner.starts = "built";
    await library.open(GAME.id);
    await library.refresh();
    expect(library.getState().states.get(GAME.id)).toHaveLength(1);
    await library.open(GAME.id, 0);
    expect(runner.loaded).toEqual([0]);

    const { library: later } = setUp(store, [GAME]);
    await later.load();
    expect(later.getState().plays.get(GAME.id)).toEqual({ playedAt: 42, rom: "built" });
  });

  it("fetches a game made here and opens it as its folder", async () => {
    const { library, openedPaths, fetched } = setUp(new MemoryLibraryStore(), [GAME]);
    await library.open(GAME.id);
    expect(fetched).toEqual(["/main.s", "/nes.cfg"]);
    expect(openedPaths).toEqual([["shooter/main.s", "shooter/nes.cfg"]]);
  });

  it("reports a game that could not be fetched", async () => {
    const { library, openedPaths } = setUp(new MemoryLibraryStore(), [
      { ...GAME, files: [{ path: "shooter/main.s", url: "/missing" }] },
    ]);
    await library.open(GAME.id);
    expect(openedPaths).toEqual([]);
    expect(library.getState()).toMatchObject({
      busy: false,
      message: "Shooter could not be loaded: 404 Not Found",
    });
  });
});
