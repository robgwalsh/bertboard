/**
 * Saved states: the whole console frozen at a moment, the last
 * {@link KEPT_STATES} for each game, kept in the browser's IndexedDB under
 * the ROM's SHA-256 like battery saves, each with a small picture of the
 * screen to choose it by. A state holds no ROM, and the emulator refuses
 * one of another game or of an older layout, so a stale state is reported
 * rather than loaded.
 */
import { STORES, openDatabase, request } from "./browser-database";
import { PICTURE_HEIGHT, PICTURE_WIDTH } from "./emulator";

/** How many states are kept for each game: saving another drops the oldest. */
export const KEPT_STATES = 5;

/** A state's picture is the screen at half size. */
export const STATE_PICTURE_WIDTH = PICTURE_WIDTH / 2;
export const STATE_PICTURE_HEIGHT = PICTURE_HEIGHT / 2;

/** A state to keep. */
export interface NewState {
  /** The ROM's name when it was saved. */
  readonly romName: string;
  readonly state: Uint8Array;
  /** The frame it was saved on. */
  readonly frame: number;
  /** The screen, `STATE_PICTURE_WIDTH` × `STATE_PICTURE_HEIGHT` RGBA (`statePicture`). */
  readonly picture: Uint8ClampedArray<ArrayBuffer>;
}

/** What is known of a kept state without loading it into the console. */
export interface StateInfo {
  /** Tells it from the game's other states; a later state has a larger one. */
  readonly id: number;
  /** The frame it was saved on; undefined for a state saved before frames were kept. */
  readonly frame: number | undefined;
  /** When it was saved, in milliseconds since 1970; undefined for one saved before times were kept. */
  readonly savedAt: number | undefined;
  /** Its picture, as `NewState.picture`; undefined for one saved before pictures were kept. */
  readonly picture: Uint8ClampedArray<ArrayBuffer> | undefined;
}

/** A kept state. */
export interface SavedState extends StateInfo {
  readonly romName: string;
  readonly state: Uint8Array;
}

/** Where states are kept between visits. */
export interface StateStore {
  /** The states kept under `key`, newest first, without the console's bytes. */
  list(key: string): Promise<readonly StateInfo[]>;
  /** The state `id` kept under `key`, if it is still kept. */
  load(key: string, id: number): Promise<SavedState | undefined>;
  /** Keeps `state` as the newest under `key`, dropping the oldest past {@link KEPT_STATES}; resolves with the states now kept. */
  save(key: string, state: NewState): Promise<readonly StateInfo[]>;
}

/** The screen's `picture` (`PICTURE_WIDTH` × `PICTURE_HEIGHT` RGBA) at half size, each pixel the mean of four. */
export function statePicture(picture: Uint8ClampedArray): Uint8ClampedArray<ArrayBuffer> {
  const small = new Uint8ClampedArray(STATE_PICTURE_WIDTH * STATE_PICTURE_HEIGHT * 4);
  const row = PICTURE_WIDTH * 4;
  for (let y = 0; y < STATE_PICTURE_HEIGHT; y++) {
    for (let x = 0; x < STATE_PICTURE_WIDTH; x++) {
      const from = y * 2 * row + x * 8;
      const to = (y * STATE_PICTURE_WIDTH + x) * 4;
      for (let channel = 0; channel < 4; channel++) {
        const at = from + channel;
        small[to + channel] =
          ((picture[at] ?? 0) +
            (picture[at + 4] ?? 0) +
            (picture[at + row] ?? 0) +
            (picture[at + row + 4] ?? 0)) /
          4;
      }
    }
  }
  return small;
}

/** What is known of `saved`, without its bytes. */
export function stateInfo({ id, frame, savedAt, picture }: SavedState): StateInfo {
  return { id, frame, savedAt, picture };
}

/** `states` (newest first) with `state` saved at `savedAt` in front, and no more than {@link KEPT_STATES}. */
export function withNewest(
  states: readonly SavedState[],
  state: NewState,
  savedAt: number,
): readonly SavedState[] {
  const id = Math.max(-1, ...states.map((kept) => kept.id)) + 1;
  return [{ ...state, id, savedAt }, ...states].slice(0, KEPT_STATES);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isOptionalNumber(value: unknown): value is number | undefined {
  return value === undefined || typeof value === "number";
}

function savedState(value: unknown): SavedState | undefined {
  if (
    !isRecord(value) ||
    typeof value["id"] !== "number" ||
    typeof value["romName"] !== "string" ||
    !(value["state"] instanceof Uint8Array) ||
    !isOptionalNumber(value["frame"]) ||
    !isOptionalNumber(value["savedAt"]) ||
    !(value["picture"] === undefined || value["picture"] instanceof Uint8ClampedArray)
  ) {
    return undefined;
  }
  return {
    id: value["id"],
    romName: value["romName"],
    state: value["state"],
    frame: value["frame"],
    savedAt: value["savedAt"],
    picture: value["picture"] === undefined ? undefined : new Uint8ClampedArray(value["picture"]),
  };
}

/**
 * The states in what the store held for a game, newest first. Before
 * several were kept, it held one state with no id, time or picture; that
 * one reads as the oldest. Anything else is left out.
 */
export function storedStates(stored: unknown): readonly SavedState[] {
  if (Array.isArray(stored)) {
    return stored
      .map(savedState)
      .filter((state) => state !== undefined)
      .sort((a, b) => b.id - a.id);
  }
  const old = isRecord(stored) ? savedState({ ...stored, id: 0 }) : undefined;
  return old === undefined ? [] : [old];
}

/** States in `factory`'s IndexedDB (`indexedDB` in the browser), stamped with the time `now` gives. */
export function indexedDbStateStore(factory: IDBFactory, now: () => number = Date.now): StateStore {
  let database: Promise<IDBDatabase> | undefined;
  const states = async (mode: IDBTransactionMode): Promise<IDBObjectStore> => {
    database ??= openDatabase(factory);
    return (await database).transaction(STORES.states, mode).objectStore(STORES.states);
  };
  const read = async (key: string): Promise<readonly SavedState[]> =>
    storedStates(await request((await states("readonly")).get(key)));
  return {
    async list(key) {
      return (await read(key)).map(stateInfo);
    },
    async load(key, id) {
      return (await read(key)).find((state) => state.id === id);
    },
    async save(key, state) {
      // Read and written in one transaction, so two saves cannot both drop the same oldest state.
      const store = await states("readwrite");
      const kept = withNewest(storedStates(await request(store.get(key))), state, now());
      await request(store.put(kept, key));
      return kept.map(stateInfo);
    },
  };
}
