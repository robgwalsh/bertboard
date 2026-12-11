import type { SavedGame, SaveStore } from "../saves";
import type { PadState } from "../input/gamepad";
import type { Platform } from "../session";
import type { Settings } from "../settings";
import {
  type NewState,
  type SavedState,
  type StateInfo,
  type StateStore,
  stateInfo,
  withNewest,
} from "../states";
import { FakeAudioOutput } from "./audio";

/** Saves kept in memory, with every save counted. */
export class MemorySaveStore implements SaveStore {
  readonly games = new Map<string, SavedGame>();
  saves = 0;

  load(key: string): Promise<SavedGame | undefined> {
    return Promise.resolve(this.games.get(key));
  }

  save(key: string, game: SavedGame): Promise<void> {
    this.saves++;
    this.games.set(key, game);
    return Promise.resolve();
  }

  remove(key: string): Promise<void> {
    this.games.delete(key);
    return Promise.resolve();
  }
}

/** Saved states kept in memory, each game's newest first, stamped with the time in `now`. */
export class MemoryStateStore implements StateStore {
  readonly states = new Map<string, readonly SavedState[]>();
  now = 0;

  list(key: string): Promise<readonly StateInfo[]> {
    return Promise.resolve((this.states.get(key) ?? []).map(stateInfo));
  }

  load(key: string, id: number): Promise<SavedState | undefined> {
    return Promise.resolve(this.states.get(key)?.find((state) => state.id === id));
  }

  save(key: string, state: NewState): Promise<readonly StateInfo[]> {
    const kept = withNewest(this.states.get(key) ?? [], state, this.now);
    this.states.set(key, kept);
    return Promise.resolve(kept.map(stateInfo));
  }
}

/** Settings kept in memory. */
export class MemorySettings implements Settings {
  readonly values = new Map<string, string>();

  read(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  write(key: string, value: string): void {
    this.values.set(key, value);
  }
}

/**
 * A gamepad in slot `index` holding the buttons numbered in `pressed`, its
 * axes at `axes`: by default a standard pad with 17 buttons and its sticks
 * centred.
 */
export function fakePad(
  index: number,
  pressed: readonly number[] = [],
  axes: readonly number[] = [0, 0, 0, 0],
  { id = "Test pad", mapping = "standard" }: { id?: string; mapping?: string } = {},
): PadState {
  return {
    index,
    id,
    mapping,
    buttons: Array.from({ length: 17 }, (_, button) => ({ pressed: pressed.includes(button) })),
    axes,
  };
}

/**
 * A platform whose display refreshes only when the test says so, and whose
 * gamepads are whatever the test connects.
 */
export class FakePlatform implements Platform {
  #next: ((time: number) => void) | undefined;
  readonly audio = new FakeAudioOutput();
  readonly saves = new MemorySaveStore();
  readonly states = new MemoryStateStore();
  readonly settings = new MemorySettings();
  /** The gamepads, by slot, as `navigator.getGamepads()` gives them. */
  readonly pads: (PadState | null)[] = [];
  readonly #padWatchers = new Set<() => void>();
  /** Why opening the sound card fails, if it does. */
  audioError: Error | undefined;

  requestFrame(callback: (time: number) => void): number {
    this.#next = callback;
    return 1;
  }

  cancelFrame(): void {
    this.#next = undefined;
  }

  gamepads(): readonly (PadState | null)[] {
    return this.pads;
  }

  watchGamepads(onChange: () => void): () => void {
    this.#padWatchers.add(onChange);
    return () => {
      this.#padWatchers.delete(onChange);
    };
  }

  /** Plugs in `pad`, or changes what it holds if it is in already. */
  connect(pad: PadState): void {
    const known = this.pads[pad.index] != null;
    this.pads[pad.index] = pad;
    if (!known) {
      this.#announcePads();
    }
  }

  /** Unplugs the pad in slot `index`. */
  disconnect(index: number): void {
    this.pads[index] = null;
    this.#announcePads();
  }

  #announcePads(): void {
    for (const watcher of this.#padWatchers) {
      watcher();
    }
  }

  openAudio(): Promise<FakeAudioOutput> {
    return this.audioError === undefined
      ? Promise.resolve(this.audio)
      : Promise.reject(this.audioError);
  }

  /** Refreshes the display at `time`. */
  refresh(time: number): void {
    const next = this.#next;
    this.#next = undefined;
    next?.(time);
  }

  get waiting(): boolean {
    return this.#next !== undefined;
  }
}
