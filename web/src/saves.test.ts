import { IDBFactory } from "fake-indexeddb";
import { describe, expect, it } from "vitest";
import { indexedDbStore } from "./project/browser-store";
import {
  BatterySave,
  SAVE_INTERVAL_MS,
  indexedDbSaveStore,
  romKey,
  type SaveRam,
  type SavedGame,
  type SaveStore,
} from "./saves";
import { MemorySaveStore } from "./test/platform";

/** Four bytes of battery-backed RAM, written when the test says. */
class FakeRam implements SaveRam {
  readonly ram = new Uint8Array(4);
  writes = 0n;

  saveRam(): Uint8Array {
    return this.ram.slice();
  }

  saveRamWrites(): bigint {
    return this.writes;
  }

  loadSaveRam(data: Uint8Array): void {
    if (data.length !== this.ram.length) {
      throw new Error("the saved RAM is the wrong size");
    }
    this.ram.set(data);
  }

  write(value: number): void {
    this.ram[0] = value;
    this.writes++;
  }
}

async function restored(store: SaveStore, ram: SaveRam, errors: string[] = []) {
  return BatterySave.restore(store, "key", "game.nes", ram, (message) => errors.push(message));
}

describe("romKey", () => {
  it("is the ROM's SHA-256", async () => {
    expect(await romKey(new TextEncoder().encode("abc"))).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });
});

describe("BatterySave", () => {
  it("restores the save kept for the ROM", async () => {
    const store = new MemorySaveStore();
    store.games.set("key", { romName: "old name.nes", ram: Uint8Array.from([7, 8, 9, 10]) });
    const ram = new FakeRam();
    const { warning } = await restored(store, ram);
    expect(warning).toBeUndefined();
    expect(Array.from(ram.ram)).toEqual([7, 8, 9, 10]);
  });

  it("starts without a save that does not fit, and says why", async () => {
    const store = new MemorySaveStore();
    store.games.set("key", { romName: "game.nes", ram: new Uint8Array(3) });
    const ram = new FakeRam();
    const { warning } = await restored(store, ram);
    expect(warning).toMatch(/^game\.nes: the save kept in this browser could not be loaded/);
    expect(Array.from(ram.ram)).toEqual([0, 0, 0, 0]);
  });

  it("saves when the RAM changes, at most every interval while the game runs", async () => {
    const store = new MemorySaveStore();
    const ram = new FakeRam();
    const { save } = await restored(store, ram);

    save.tick(0);
    expect(store.saves).toBe(0);
    ram.write(1);
    save.tick(100);
    expect(store.saves).toBe(1);
    ram.write(2);
    save.tick(100 + SAVE_INTERVAL_MS - 1);
    expect(store.saves).toBe(1);
    save.tick(100 + SAVE_INTERVAL_MS);
    expect(store.saves).toBe(2);
    expect(store.games.get("key")).toEqual({
      romName: "game.nes",
      ram: Uint8Array.from([2, 0, 0, 0]),
    });
  });

  it("saves at once when flushed, and only if something changed", async () => {
    const store = new MemorySaveStore();
    const ram = new FakeRam();
    const { save } = await restored(store, ram);
    await save.flush();
    expect(store.saves).toBe(0);
    ram.write(5);
    const flushing = save.flush();
    // The RAM is copied before flush returns, so the emulator may go at once.
    ram.ram[0] = 99;
    await flushing;
    expect(store.games.get("key")?.ram[0]).toBe(5);
    await save.flush();
    expect(store.saves).toBe(1);
  });

  it("reports a save that fails", async () => {
    const failing: SaveStore = {
      load: () => Promise.resolve(undefined),
      save: () => Promise.reject(new Error("quota exceeded")),
      remove: () => Promise.resolve(),
    };
    const ram = new FakeRam();
    const errors: string[] = [];
    const { save } = await restored(failing, ram, errors);
    ram.write(1);
    await save.flush();
    expect(errors).toEqual(["The game could not be saved: quota exceeded"]);
  });
});

describe("indexedDbSaveStore", () => {
  it("keeps saves by key", async () => {
    const store = indexedDbSaveStore(new IDBFactory());
    const game: SavedGame = { romName: "zelda.nes", ram: Uint8Array.from([1, 2, 3]) };
    await store.save("abc", game);
    expect(await store.load("abc")).toEqual(game);
    expect(await store.load("def")).toBeUndefined();
    await store.remove("abc");
    expect(await store.load("abc")).toBeUndefined();
  });

  it("adds saves to a database from before them, keeping its project", async () => {
    const factory = new IDBFactory();
    await new Promise<void>((resolve, reject) => {
      const opening = factory.open("nes", 1);
      opening.addEventListener("upgradeneeded", () => {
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
    const saves = indexedDbSaveStore(factory);
    await saves.save("abc", { romName: "game.nes", ram: new Uint8Array(1) });
    expect((await saves.load("abc"))?.romName).toBe("game.nes");
  });
});
