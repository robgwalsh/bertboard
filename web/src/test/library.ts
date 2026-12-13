import type { LibraryStore } from "../library/browser-library";
import type { OpenedFile } from "../files";
import type { LibraryEntry, Play } from "../library/library";
import type { GameRunner } from "../library/runner";

/** A library kept in memory, for tests. */
export class MemoryLibraryStore implements LibraryStore {
  readonly entries = new Map<string, LibraryEntry>();
  readonly played = new Map<string, Play>();

  list(): Promise<LibraryEntry[]> {
    return Promise.resolve([...this.entries.values()]);
  }

  put(entry: LibraryEntry): Promise<void> {
    this.entries.set(entry.id, entry);
    return Promise.resolve();
  }

  remove(id: string): Promise<void> {
    this.entries.delete(id);
    this.played.delete(id);
    return Promise.resolve();
  }

  plays(): Promise<Map<string, Play>> {
    return Promise.resolve(new Map(this.played));
  }

  putPlay(id: string, play: Play): Promise<void> {
    this.played.set(id, play);
    return Promise.resolve();
  }
}

/** Records what it is asked to open, and starts whatever ROM the test says. */
export class FakeRunner implements GameRunner {
  /** The paths of each set of files opened. */
  readonly opened: string[][] = [];
  /** The saved states loaded. */
  readonly loaded: number[] = [];
  /** The SHA-256 of the ROM that opening files starts; undefined if it starts none. */
  starts: string | undefined;

  open(files: readonly OpenedFile[]): Promise<string | undefined> {
    this.opened.push(files.map((file) => file.path));
    return Promise.resolve(this.starts);
  }

  loadState(id: number): Promise<void> {
    this.loaded.push(id);
    return Promise.resolve();
  }
}
