/** Keeps the user's library in the browser's IndexedDB. */
import { STORES, openDatabase, request } from "../browser-database";
import { type LibraryEntry, type Play, isLibraryEntry, isPlay } from "./library";

/** Where the library is kept between visits. */
export interface LibraryStore {
  /** Every entry kept. */
  list(): Promise<LibraryEntry[]>;
  /** Keeps `entry`, replacing one with the same id. */
  put(entry: LibraryEntry): Promise<void>;
  /** Removes the entry `id`, and when it was played. */
  remove(id: string): Promise<void>;
  /** When each entry that has been played last was, by its id. */
  plays(): Promise<Map<string, Play>>;
  /** Keeps `play` as the last of the entry `id`. */
  putPlay(id: string, play: Play): Promise<void>;
}

/** The library in `factory`'s IndexedDB: `indexedDB` in the browser. */
export function indexedDbLibraryStore(factory: IDBFactory): LibraryStore {
  let database: Promise<IDBDatabase> | undefined;
  const objects = async (
    store: typeof STORES.library | typeof STORES.plays,
    mode: IDBTransactionMode,
  ): Promise<IDBObjectStore> => {
    database ??= openDatabase(factory);
    return (await database).transaction(store, mode).objectStore(store);
  };
  return {
    async list() {
      const stored: unknown[] = await request((await objects(STORES.library, "readonly")).getAll());
      return stored.filter(isLibraryEntry);
    },
    async put(entry) {
      await request((await objects(STORES.library, "readwrite")).put(entry, entry.id));
    },
    async remove(id) {
      await request((await objects(STORES.library, "readwrite")).delete(id));
      await request((await objects(STORES.plays, "readwrite")).delete(id));
    },
    async plays() {
      const store = await objects(STORES.plays, "readonly");
      // Asked together, in one transaction, so the keys and the values agree.
      const [ids, stored]: [IDBValidKey[], unknown[]] = await Promise.all([
        request(store.getAllKeys()),
        request(store.getAll()),
      ]);
      const plays = new Map<string, Play>();
      ids.forEach((id, index) => {
        const play = stored[index];
        if (typeof id === "string" && isPlay(play)) {
          plays.set(id, play);
        }
      });
      return plays;
    },
    async putPlay(id, play) {
      await request((await objects(STORES.plays, "readwrite")).put(play, id));
    },
  };
}
