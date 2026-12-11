import type { LibraryStore } from "../library/browser-library";
import type { LibraryEntry } from "../library/library";

/** A library kept in memory, for tests. */
export class MemoryLibraryStore implements LibraryStore {
  readonly entries = new Map<string, LibraryEntry>();

  list(): Promise<LibraryEntry[]> {
    return Promise.resolve([...this.entries.values()]);
  }

  put(entry: LibraryEntry): Promise<void> {
    this.entries.set(entry.id, entry);
    return Promise.resolve();
  }

  remove(id: string): Promise<void> {
    this.entries.delete(id);
    return Promise.resolve();
  }
}
