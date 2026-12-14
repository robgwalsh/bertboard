/**
 * The Play dialog's store: the library, which is the games made in this
 * repository and the user's own, with when they were played and their saved
 * states, and opening them. React reads it with
 * `useSyncExternalStore`, as with the session and the workbench.
 */
import type { OpenedFile } from "../files";
import { type BuiltinGame, type ByteLoader, gameFiles } from "../games/catalogue";
import type { StateInfo, StateStore } from "../states";
import type { LibraryStore } from "./browser-library";
import { type ListedGame, type Play, entriesFromFiles, entryFiles, madeGame } from "./library";
import type { GameRunner } from "./runner";

export interface LibraryState {
  /** The library, the games made here among the user's own, by name. */
  readonly entries: readonly ListedGame[];
  /** The last time each entry that has been played was, by its id. */
  readonly plays: ReadonlyMap<string, Play>;
  /** The saved states of each entry that has any, newest first, by its id, as {@link Library.refresh} last read them. */
  readonly states: ReadonlyMap<string, readonly StateInfo[]>;
  /** Whether the library has been read from storage yet. */
  readonly loaded: boolean;
  /** Whether files are being added or a game fetched. */
  readonly busy: boolean;
  /** What went wrong last, or what was not added, for the user. */
  readonly message: string | undefined;
}

const INITIAL: LibraryState = {
  entries: [],
  plays: new Map(),
  states: new Map(),
  loaded: false,
  busy: false,
  message: undefined,
};

/** What a library works with. */
export interface LibraryParts {
  /** The games made here, which are always in it. */
  readonly games: readonly BuiltinGame[];
  /** Where the library is kept. */
  readonly store: LibraryStore;
  /** Where the games' saved states are kept. */
  readonly states: Pick<StateStore, "list">;
  /** How a game is opened. */
  readonly runner: GameRunner;
  /** How a bundled game's files are fetched. */
  readonly load: ByteLoader;
  /** The clock that dates what is added and played. */
  readonly now?: () => number;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function byName(a: ListedGame, b: ListedGame): number {
  return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
}

export class Library {
  readonly #store: LibraryStore;
  readonly #states: Pick<StateStore, "list">;
  readonly #runner: GameRunner;
  readonly #load: ByteLoader;
  readonly #now: () => number;
  readonly #listeners = new Set<() => void>();
  #state: LibraryState;

  constructor({ games, store, states, runner, load, now = Date.now }: LibraryParts) {
    this.#state = { ...INITIAL, entries: games.map(madeGame).sort(byName) };
    this.#store = store;
    this.#states = states;
    this.#runner = runner;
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
      const plays = await this.#store.plays();
      this.#update({
        entries: [...this.#state.entries, ...entries].sort(byName),
        plays,
        loaded: true,
      });
    } catch (error) {
      this.#update({
        loaded: true,
        message: `The library could not be read: ${errorMessage(error)}`,
      });
    }
  }

  /** Reads the saved states of every game in the library. */
  async refresh(): Promise<void> {
    try {
      const listed = await Promise.all(
        this.#state.entries.map(async ({ id }) => {
          const rom = this.romOf(id);
          return [id, rom === undefined ? [] : await this.#states.list(rom)] as const;
        }),
      );
      this.#update({ states: new Map(listed.filter(([, states]) => states.length > 0)) });
    } catch (error) {
      this.#update({ message: `The saved states could not be read: ${errorMessage(error)}` });
    }
  }

  /**
   * The SHA-256 of the ROM the entry `id` runs: a ROM's own, or the one a
   * project or a game made here built when it was last played, undefined if
   * it never was.
   */
  romOf(id: string): string | undefined {
    const entry = this.#state.entries.find((candidate) => candidate.id === id);
    return entry?.kind === "rom" ? id : this.#state.plays.get(id)?.rom;
  }

  /** Notes that the ROM `rom` (its SHA-256) was played just now, if it is the library's. */
  async played(rom: string): Promise<void> {
    const entry = this.#state.entries.find((candidate) => this.romOf(candidate.id) === rom);
    if (entry !== undefined) {
      await this.#record(entry.id, rom);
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
      // A game may have been played, and saved, before it was added.
      await this.refresh();
    } catch (error) {
      this.#update({ busy: false, message: `Not added: ${errorMessage(error)}` });
    }
  }

  /** Removes one of the user's games; those made here stay. */
  async remove(id: string): Promise<void> {
    if (this.#state.entries.some((entry) => entry.id === id && entry.kind === "made")) {
      return;
    }
    try {
      await this.#store.remove(id);
      const plays = new Map(this.#state.plays);
      plays.delete(id);
      this.#update({ entries: this.#state.entries.filter((entry) => entry.id !== id), plays });
    } catch (error) {
      this.#update({ message: `Not removed: ${errorMessage(error)}` });
    }
  }

  /**
   * Opens a game from the library, at its saved state `state` if given. The
   * state is loaded only into the ROM it was listed under: if the game does
   * not open, another is still running.
   */
  async open(id: string, state?: number): Promise<void> {
    const entry = this.#state.entries.find((candidate) => candidate.id === id);
    if (entry === undefined) {
      return;
    }
    const listedUnder = this.romOf(id);
    this.#update({ message: undefined });
    const files = entry.kind === "made" ? await this.#fetch(entry.game) : entryFiles(entry);
    if (files === undefined) {
      return;
    }
    const started = await this.#runner.open(files);
    if (started === undefined) {
      return;
    }
    if (state !== undefined && started === listedUnder) {
      await this.#runner.loadState(state);
    }
    await this.#record(id, started);
  }

  /** The files of a game made here, which open as a project; undefined, and reported, if they could not be fetched. */
  async #fetch(game: BuiltinGame): Promise<OpenedFile[] | undefined> {
    this.#update({ busy: true });
    try {
      const files = await gameFiles(game, this.#load);
      this.#update({ busy: false });
      return files;
    } catch (error) {
      this.#update({
        busy: false,
        message: `${game.title} could not be loaded: ${errorMessage(error)}`,
      });
      return undefined;
    }
  }

  /** Keeps that the entry `id` was played just now, as the ROM `rom`. */
  async #record(id: string, rom: string): Promise<void> {
    const play = { playedAt: this.#now(), rom };
    this.#update({ plays: new Map([...this.#state.plays, [id, play]]) });
    try {
      await this.#store.putPlay(id, play);
    } catch (error) {
      this.#update({
        message: `When the game was played could not be kept: ${errorMessage(error)}`,
      });
    }
  }

  #update(change: Partial<LibraryState>): void {
    this.#state = { ...this.#state, ...change };
    for (const listener of this.#listeners) {
      listener();
    }
  }
}
