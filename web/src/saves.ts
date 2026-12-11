/**
 * Battery saves. A cartridge with a battery keeps its RAM at `$6000` with
 * the power off, and games save there; here the browser's IndexedDB plays
 * the battery. Saves are keyed by the ROM's SHA-256, so a renamed file
 * finds its save and a rebuilt or different one does not.
 */
import { STORES, openDatabase, request } from "./browser-database";

/** One game's saved RAM. */
export interface SavedGame {
  /** The ROM's name when it was saved, to show which game a save is for. */
  readonly romName: string;
  readonly ram: Uint8Array;
}

/** Where saves are kept between visits. */
export interface SaveStore {
  load(key: string): Promise<SavedGame | undefined>;
  save(key: string, game: SavedGame): Promise<void>;
  remove(key: string): Promise<void>;
}

function isSavedGame(value: unknown): value is SavedGame {
  return (
    typeof value === "object" &&
    value !== null &&
    "romName" in value &&
    typeof value.romName === "string" &&
    "ram" in value &&
    value.ram instanceof Uint8Array
  );
}

/** Saves in `factory`'s IndexedDB: `indexedDB` in the browser. */
export function indexedDbSaveStore(factory: IDBFactory): SaveStore {
  let database: Promise<IDBDatabase> | undefined;
  const saves = async (mode: IDBTransactionMode): Promise<IDBObjectStore> => {
    database ??= openDatabase(factory);
    return (await database).transaction(STORES.saves, mode).objectStore(STORES.saves);
  };
  return {
    async load(key) {
      const stored: unknown = await request((await saves("readonly")).get(key));
      return isSavedGame(stored) ? stored : undefined;
    },
    async save(key, game) {
      await request((await saves("readwrite")).put(game, key));
    },
    async remove(key) {
      await request((await saves("readwrite")).delete(key));
    },
  };
}

/** The key a ROM's save is kept under: its SHA-256, in hexadecimal. */
export async function romKey(rom: Uint8Array): Promise<string> {
  // Copied, because the digest only reads memory that cannot be shared.
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(rom)));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** What a battery save needs of the emulator. */
export interface SaveRam {
  /** A copy of the battery-backed RAM; undefined without a battery. */
  saveRam(): Uint8Array | undefined;
  /** Writes to that RAM since power-on. */
  saveRamWrites(): bigint;
  /** @throws Error if `data` does not fit the cartridge's RAM */
  loadSaveRam(data: Uint8Array): void;
}

/** The shortest time between saves while a game keeps writing its RAM. */
export const SAVE_INTERVAL_MS = 2000;

/**
 * Keeps one running cartridge's battery-backed RAM in a store: restored
 * when the game is opened, saved again whenever it changes, at most every
 * {@link SAVE_INTERVAL_MS} while the game runs and at once when asked.
 */
export class BatterySave {
  readonly #store: SaveStore;
  readonly #key: string;
  readonly #romName: string;
  readonly #ram: SaveRam;
  readonly #onError: (message: string) => void;
  /** The RAM's write count when it was last saved or restored. */
  #savedWrites: bigint;
  /** When the game last saved, on the clock `tick` is given. */
  #lastSave: number | undefined;

  private constructor(
    store: SaveStore,
    key: string,
    romName: string,
    ram: SaveRam,
    onError: (message: string) => void,
  ) {
    this.#store = store;
    this.#key = key;
    this.#romName = romName;
    this.#ram = ram;
    this.#onError = onError;
    this.#savedWrites = ram.saveRamWrites();
  }

  /**
   * Puts the save kept for the ROM `key` back into `ram`, if there is one,
   * and keeps it from then on. Returns a warning for the user if the save
   * could not be read or does not fit; the game then starts without it.
   */
  static async restore(
    store: SaveStore,
    key: string,
    romName: string,
    ram: SaveRam,
    onError: (message: string) => void,
  ): Promise<{ save: BatterySave; warning: string | undefined }> {
    let warning: string | undefined;
    try {
      const saved = await store.load(key);
      if (saved !== undefined) {
        ram.loadSaveRam(saved.ram);
      }
    } catch (error) {
      warning = `${romName}: the save kept in this browser could not be loaded (${errorMessage(error)}), so the game starts without it, and its next save replaces it.`;
    }
    return { save: new BatterySave(store, key, romName, ram, onError), warning };
  }

  /** After frames have run, at `now` (milliseconds): saves if the RAM changed and enough time has passed. */
  tick(now: number): void {
    if (this.#ram.saveRamWrites() === this.#savedWrites) {
      return;
    }
    if (this.#lastSave !== undefined && now - this.#lastSave < SAVE_INTERVAL_MS) {
      return;
    }
    this.#lastSave = now;
    void this.flush();
  }

  /** Deletes the kept save. The RAM in the running game is left as it is. */
  erase(): Promise<void> {
    return this.#store.remove(this.#key);
  }

  /**
   * Saves now if the RAM changed. The RAM is copied before this returns, so
   * the emulator may be released at once.
   */
  flush(): Promise<void> {
    const writes = this.#ram.saveRamWrites();
    const ram = this.#ram.saveRam();
    if (writes === this.#savedWrites || ram === undefined) {
      return Promise.resolve();
    }
    this.#savedWrites = writes;
    return this.#store.save(this.#key, { romName: this.#romName, ram }).catch((error: unknown) => {
      this.#onError(`The game could not be saved: ${errorMessage(error)}`);
    });
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
