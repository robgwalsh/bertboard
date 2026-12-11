/** Keeps the user's library in the browser's IndexedDB. */
import { STORES, openDatabase, request } from "../browser-database";
import { type LibraryEntry, isLibraryEntry } from "./library";

/** Where the library is kept between visits. */
export interface LibraryStore {
  /** Every entry kept. */
  list(): Promise<LibraryEntry[]>;
  /** Keeps `entry`, replacing one with the same id. */
  put(entry: LibraryEntry): Promise<void>;
  remove(id: string): Promise<void>;
}

/** The library in `factory`'s IndexedDB: `indexedDB` in the browser. */
export function indexedDbLibraryStore(factory: IDBFactory): LibraryStore {
  let database: Promise<IDBDatabase> | undefined;
  const library = async (mode: IDBTransactionMode): Promise<IDBObjectStore> => {
    database ??= openDatabase(factory);
    return (await database).transaction(STORES.library, mode).objectStore(STORES.library);
  };
  return {
    async list() {
      const stored: unknown[] = await request((await library("readonly")).getAll());
      return stored.filter(isLibraryEntry);
    },
    async put(entry) {
      await request((await library("readwrite")).put(entry, entry.id));
    },
    async remove(id) {
      await request((await library("readwrite")).delete(id));
    },
  };
}
