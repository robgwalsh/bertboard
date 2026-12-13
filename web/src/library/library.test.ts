import { zipSync } from "fflate";
import { IDBFactory } from "fake-indexeddb";
import { describe, expect, it } from "vitest";
import type { OpenedFile } from "../files";
import { indexedDbStore } from "../project/browser-store";
import { encodeText } from "../project/project";
import { romKey } from "../saves";
import type { StateInfo } from "../states";
import { indexedDbLibraryStore } from "./browser-library";
import {
  type LibraryEntry,
  byLastPlayed,
  entriesFromFiles,
  entryFiles,
  entrySize,
  filterEntries,
  isLibraryEntry,
  isPlay,
  lastPlayed,
} from "./library";

function opened(path: string, contents: Uint8Array<ArrayBuffer> | string): OpenedFile {
  const file = new File([contents], path.slice(path.lastIndexOf("/") + 1));
  return { file, path, size: file.size };
}

const ROM = Uint8Array.from([0x4e, 0x45, 0x53, 0x1a, 1, 2, 3]);
const OTHER_ROM = Uint8Array.from([0x4e, 0x45, 0x53, 0x1a, 9]);
const SOURCE = "main:\n    jmp main\n";
const CONFIG = "MEMORY {}\nSEGMENTS {}\n";

describe("entriesFromFiles", () => {
  it("makes an entry per ROM, carrying the files beside it that describe it", async () => {
    const entries = await entriesFromFiles(
      [
        opened("roms/game.nes", ROM),
        opened("roms/game.dbg", "version\tmajor=2,minor=0"),
        opened("roms/game.s", SOURCE),
        opened("roms/notes.txt", "not part of it"),
        opened("roms/game.sav", new Uint8Array(8)),
        opened("roms/other.nes", OTHER_ROM),
        opened("roms/.DS_Store", "hidden"),
      ],
      1234,
    );
    expect(entries.map((entry) => [entry.name, entry.kind])).toEqual([
      ["game", "rom"],
      ["other", "rom"],
    ]);
    const [game] = entries;
    expect(game?.id).toBe(await romKey(ROM));
    expect(game?.added).toBe(1234);
    expect(game?.files.map((file) => file.path)).toEqual([
      "roms/game.nes",
      "roms/game.dbg",
      "roms/game.s",
    ]);
  });

  it("keeps a folder of sources that builds as a project, named after its folder", async () => {
    const entries = await entriesFromFiles(
      [
        opened("work/games/shooter/main.s", SOURCE),
        opened("work/games/shooter/nes.cfg", CONFIG),
        opened("work/scraps/half.s", SOURCE),
      ],
      0,
    );
    expect(entries).toHaveLength(1);
    const [project] = entries;
    expect(project?.kind).toBe("project");
    expect(project?.name).toBe("shooter");
    expect(project?.files.map((file) => file.path)).toEqual(["shooter/main.s", "shooter/nes.cfg"]);
  });

  it("opens .zip files, and keeps a game found twice once", async () => {
    const zip = zipSync({ "pack/game.nes": ROM, "pack/game.s": encodeText(SOURCE) });
    const entries = await entriesFromFiles(
      [opened("pack.zip", zip), opened("elsewhere/game.nes", ROM)],
      0,
    );
    expect(entries.map((entry) => entry.id)).toEqual([await romKey(ROM)]);
  });

  it("finds nothing among files that are neither ROMs nor projects", async () => {
    expect(await entriesFromFiles([opened("readme.txt", "hello")], 0)).toEqual([]);
  });
});

describe("entryFiles", () => {
  it("gives back the files to open, as dropped", async () => {
    const [entry] = await entriesFromFiles(
      [opened("roms/game.nes", ROM), opened("roms/game.s", SOURCE)],
      0,
    );
    if (entry === undefined) {
      throw new Error("no entry");
    }
    const files = entryFiles(entry);
    expect(files.map((file) => [file.path, file.size])).toEqual([
      ["roms/game.nes", ROM.length],
      ["roms/game.s", SOURCE.length],
    ]);
    const [rom] = files;
    expect(rom && new Uint8Array(await rom.file.arrayBuffer())).toEqual(ROM);
    expect(entrySize(entry)).toBe(ROM.length + SOURCE.length);
  });
});

describe("filterEntries", () => {
  const named = (name: string): LibraryEntry => ({
    id: name,
    name,
    kind: "rom",
    added: 0,
    files: [],
  });
  const entries = [named("Mega Blast"), named("Gorlorn"), named("megaman")];

  it("keeps the entries whose names contain the filter, ignoring case", () => {
    expect(filterEntries(entries, "MEGA").map((entry) => entry.name)).toEqual([
      "Mega Blast",
      "megaman",
    ]);
    expect(filterEntries(entries, "a b").map((entry) => entry.name)).toEqual(["Mega Blast"]);
    expect(filterEntries(entries, "zelda")).toEqual([]);
  });

  it("keeps every entry for a blank filter", () => {
    expect(filterEntries(entries, "")).toBe(entries);
    expect(filterEntries(entries, "  ")).toBe(entries);
  });
});

describe("lastPlayed", () => {
  const saved = (savedAt: number | undefined): StateInfo => ({
    id: 0,
    frame: 1,
    savedAt,
    picture: undefined,
  });

  it("is when the game last ran, or its newest state if that is later", () => {
    const play = { playedAt: 100, rom: "abc" };
    expect(lastPlayed(undefined, [])).toBeUndefined();
    expect(lastPlayed(play, [])).toBe(100);
    expect(lastPlayed(play, [saved(90)])).toBe(100);
    expect(lastPlayed(undefined, [saved(90), saved(80)]), "saved before plays were kept").toBe(90);
    expect(lastPlayed(undefined, [saved(undefined)])).toBeUndefined();
  });
});

describe("byLastPlayed", () => {
  it("puts the last played first, and the rest after in the order they came", () => {
    const entry = (name: string): LibraryEntry => ({
      id: name,
      name,
      kind: "rom",
      added: 0,
      files: [],
    });
    const times = new Map([
      ["b", 10],
      ["d", 20],
    ]);
    const sorted = byLastPlayed(["a", "b", "c", "d"].map(entry), ({ id }) => times.get(id));
    expect(sorted.map(({ name }) => name)).toEqual(["d", "b", "a", "c"]);
  });
});

describe("isPlay", () => {
  it("accepts what was kept and nothing else", () => {
    expect(isPlay({ playedAt: 1, rom: "abc" })).toBe(true);
    expect(isPlay({ playedAt: "today", rom: "abc" })).toBe(false);
    expect(isPlay({ playedAt: 1 })).toBe(false);
    expect(isPlay(null)).toBe(false);
  });
});

describe("isLibraryEntry", () => {
  it("accepts entries and refuses anything else", () => {
    const entry: LibraryEntry = {
      id: "abc",
      name: "game",
      kind: "rom",
      added: 0,
      files: [{ path: "game.nes", data: ROM }],
    };
    expect(isLibraryEntry(entry)).toBe(true);
    expect(isLibraryEntry({ ...entry, kind: "tape" })).toBe(false);
    expect(isLibraryEntry({ ...entry, files: [{ path: "game.nes", data: [1, 2] }] })).toBe(false);
    expect(isLibraryEntry(null)).toBe(false);
  });
});

describe("indexedDbLibraryStore", () => {
  it("keeps entries by id", async () => {
    const store = indexedDbLibraryStore(new IDBFactory());
    const entry: LibraryEntry = {
      id: "abc",
      name: "game",
      kind: "rom",
      added: 5,
      files: [{ path: "game.nes", data: ROM }],
    };
    await store.put(entry);
    await store.put({ ...entry, id: "def", name: "second" });
    expect((await store.list()).map((kept) => kept.name).sort()).toEqual(["game", "second"]);
    await store.remove("abc");
    expect(await store.list()).toEqual([{ ...entry, id: "def", name: "second" }]);
  });

  it("keeps when each entry was last played, until it is removed", async () => {
    const store = indexedDbLibraryStore(new IDBFactory());
    expect(await store.plays()).toEqual(new Map());
    await store.putPlay("abc", { playedAt: 1, rom: "abc" });
    await store.putPlay("def", { playedAt: 2, rom: "123" });
    await store.putPlay("abc", { playedAt: 3, rom: "abc" });
    expect(await store.plays()).toEqual(
      new Map([
        ["abc", { playedAt: 3, rom: "abc" }],
        ["def", { playedAt: 2, rom: "123" }],
      ]),
    );
    await store.remove("abc");
    expect([...(await store.plays()).keys()]).toEqual(["def"]);
  });

  it("adds the library to a database from before it, keeping its project", async () => {
    const factory = new IDBFactory();
    await new Promise<void>((resolve, reject) => {
      const opening = factory.open("nes", 3);
      opening.addEventListener("upgradeneeded", () => {
        for (const name of ["saves", "states"]) {
          opening.result.createObjectStore(name);
        }
        opening.result
          .createObjectStore("projects")
          .put({ name: "kept", files: [["main.s", new Uint8Array([0x3b])]] }, "current");
      });
      opening.addEventListener("success", () => {
        opening.result.close();
        resolve();
      });
      opening.addEventListener("error", () => {
        reject(opening.error ?? new Error("could not open"));
      });
    });

    expect((await indexedDbStore(factory).load())?.name).toBe("kept");
    const library = indexedDbLibraryStore(factory);
    expect(await library.list()).toEqual([]);
    expect(await library.plays()).toEqual(new Map());
  });
});
