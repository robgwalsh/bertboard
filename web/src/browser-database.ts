/**
 * The page's IndexedDB database, which keeps what should outlast a visit:
 * the project being edited, the games' saves and their saved states, the
 * user's library of games, and when each was last played.
 */

const DATABASE = "nes";
/** Version 1 kept projects; version 2 added saves; version 3, states; version 4, the library; version 5, plays. */
const VERSION = 5;

/** The database's object stores. */
export const STORES = {
  projects: "projects",
  saves: "saves",
  states: "states",
  library: "library",
  plays: "plays",
} as const;

/** Resolves with what an IndexedDB request returns. */
export function request<T>(pending: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    pending.addEventListener("success", () => {
      resolve(pending.result);
    });
    pending.addEventListener("error", () => {
      reject(pending.error ?? new Error("IndexedDB request failed"));
    });
  });
}

/** Opens the database in `factory` (`indexedDB` in the browser), creating any store it lacks. */
export async function openDatabase(factory: IDBFactory): Promise<IDBDatabase> {
  const opening = factory.open(DATABASE, VERSION);
  opening.addEventListener("upgradeneeded", () => {
    const database = opening.result;
    for (const store of Object.values(STORES)) {
      if (!database.objectStoreNames.contains(store)) {
        database.createObjectStore(store);
      }
    }
  });
  const database = await request(opening);
  // A newer version of the page, open in another tab, waits for this one
  // to let go before it can upgrade the database.
  database.addEventListener("versionchange", () => {
    database.close();
  });
  return database;
}
