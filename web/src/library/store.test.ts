import { describe, expect, it } from "vitest";
import type { OpenedFile } from "../files";
import type { BuiltinGame } from "../games/catalogue";
import { MemoryLibraryStore } from "../test/library";
import { Library } from "./store";

function opened(path: string, contents: Uint8Array<ArrayBuffer> | string): OpenedFile {
  const file = new File([contents], path.slice(path.lastIndexOf("/") + 1));
  return { file, path, size: file.size };
}

const ROM = Uint8Array.from([0x4e, 0x45, 0x53, 0x1a, 1]);

/** A library over `store` that records what it opens and fetches. */
function setUp(store = new MemoryLibraryStore()) {
  const openedPaths: string[][] = [];
  const fetched: string[] = [];
  const library = new Library(
    store,
    (files) => {
      openedPaths.push(files.map((file) => file.path));
      return Promise.resolve();
    },
    (url) => {
      fetched.push(url);
      if (url.endsWith("missing")) {
        return Promise.reject(new Error("404 Not Found"));
      }
      return Promise.resolve(new TextEncoder().encode(url));
    },
    () => 42,
  );
  return { library, store, openedPaths, fetched };
}

const GAME: BuiltinGame = {
  id: "shooter",
  title: "Shooter",
  description: "",
  controls: "",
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
    expect(entries.every((entry) => entry.added === 42)).toBe(true);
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

  it("fetches a game made here and opens it as its folder", async () => {
    const { library, openedPaths, fetched } = setUp();
    await library.play(GAME);
    expect(fetched).toEqual(["/main.s", "/nes.cfg"]);
    expect(openedPaths).toEqual([["shooter/main.s", "shooter/nes.cfg"]]);
  });

  it("reports a game that could not be fetched", async () => {
    const { library, openedPaths } = setUp();
    await library.play({ ...GAME, files: [{ path: "shooter/main.s", url: "/missing" }] });
    expect(openedPaths).toEqual([]);
    expect(library.getState()).toMatchObject({
      busy: false,
      message: "Shooter could not be loaded: 404 Not Found",
    });
  });
});
