/**
 * The Game Browser's store: the games made in this repository and the
 * user's library, and opening either. React reads it with
 * `useSyncExternalStore`, as with the session and the workbench.
 */
import type { OpenedFile } from "../files";
import { type BuiltinGame, type ByteLoader, gameFiles } from "../games/catalogue";
import type { LibraryStore } from "./browser-library";
import { type LibraryEntry, entriesFromFiles, entryFiles } from "./library";

export interface LibraryState {
  /** The library, by name. */
  readonly entries: readonly LibraryEntry[];
  /** Whether the library has been read from storage yet. */
  readonly loaded: boolean;
  /** Whether files are being added or a game fetched. */
  readonly busy: boolean;
  /** What went wrong last, or what was not added, for the user. */
  readonly message: string | undefined;
}

const INITIAL: LibraryState = { entries: [], loaded: false, busy: false, message: undefined };

/** Opens files as if the user had dropped them: `Workbench.open` in the app. */
export type Opener = (files: readonly OpenedFile[]) => Promise<void>;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function byName(a: LibraryEntry, b: LibraryEntry): number {
  return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
}

export class Library {
  readonly #store: LibraryStore;
  readonly #open: Opener;
  readonly #load: ByteLoader;
  readonly #now: () => number;
  readonly #listeners = new Set<() => void>();
  #state = INITIAL;

  /**
   * @param store where the library is kept
   * @param open how a game is opened
   * @param load how a bundled game's files are fetched
   * @param now the clock that dates what is added
   */
  constructor(store: LibraryStore, open: Opener, load: ByteLoader, now: () => number = Date.now) {
    this.#store = store;
    this.#open = open;
    this.#load = load;
    this.#now = now;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  readonly getState = (): LibraryState => this.#state;

  /** Reads the library kept in this browser. */
  async load(): Promise<void> {
    try {
      const entries = await this.#store.list();
      this.#update({ entries: entries.sort(byName), loaded: true });
    } catch (error) {
      this.#update({
        loaded: true,
        message: `The library could not be read: ${errorMessage(error)}`,
      });
    }
  }

  /**
   * Adds the ROMs and projects among what the user picked or dropped. A game
   * already in the library keeps its place and date.
   */
  async add(opened: readonly OpenedFile[]): Promise<void> {
    this.#update({ busy: true, message: undefined });
    try {
      const found = await entriesFromFiles(opened, this.#now());
      if (found.length === 0) {
        this.#update({
          busy: false,
          message: "Nothing to add: no .nes files, or folders of sources that build, among those.",
        });
        return;
      }
      const kept = new Set(this.#state.entries.map((entry) => entry.id));
      const added = found.filter((entry) => !kept.has(entry.id));
      for (const entry of added) {
        await this.#store.put(entry);
      }
      this.#update({
        busy: false,
        entries: [...this.#state.entries, ...added].sort(byName),
        message: added.length === 0 ? "Those are already in the library." : undefined,
      });
    } catch (error) {
      this.#update({ busy: false, message: `Not added: ${errorMessage(error)}` });
    }
  }

  async remove(id: string): Promise<void> {
    try {
      await this.#store.remove(id);
      this.#update({ entries: this.#state.entries.filter((entry) => entry.id !== id) });
    } catch (error) {
      this.#update({ message: `Not removed: ${errorMessage(error)}` });
    }
  }

  /** Opens a game from the library. */
  async open(id: string): Promise<void> {
    const entry = this.#state.entries.find((candidate) => candidate.id === id);
    if (entry !== undefined) {
      this.#update({ message: undefined });
      await this.#open(entryFiles(entry));
    }
  }

  /** Opens one of the games made here, as a project. */
  async play(game: BuiltinGame): Promise<void> {
    this.#update({ busy: true, message: undefined });
    let files: OpenedFile[];
    try {
      files = await gameFiles(game, this.#load);
    } catch (error) {
      this.#update({
        busy: false,
        message: `${game.title} could not be loaded: ${errorMessage(error)}`,
      });
      return;
    }
    this.#update({ busy: false });
    await this.#open(files);
  }

  #update(change: Partial<LibraryState>): void {
    this.#state = { ...this.#state, ...change };
    for (const listener of this.#listeners) {
      listener();
    }
  }
}
