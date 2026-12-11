import { IDBFactory } from "fake-indexeddb";
import { describe, expect, it } from "vitest";
import { STORES, openDatabase, request } from "./browser-database";
import { PICTURE_HEIGHT, PICTURE_WIDTH } from "./emulator";
import {
  KEPT_STATES,
  type NewState,
  STATE_PICTURE_HEIGHT,
  STATE_PICTURE_WIDTH,
  indexedDbStateStore,
  statePicture,
  storedStates,
} from "./states";

const STATE = Uint8Array.from([1, 2, 3]);
const PICTURE = new Uint8ClampedArray(STATE_PICTURE_WIDTH * STATE_PICTURE_HEIGHT * 4);

function newState(frame: number): NewState {
  return { romName: "game.nes", state: STATE, frame, picture: PICTURE };
}

async function stored(factory: IDBFactory, key: string, value: unknown): Promise<void> {
  const database = await openDatabase(factory);
  await request(
    database.transaction(STORES.states, "readwrite").objectStore(STORES.states).put(value, key),
  );
  database.close();
}

describe("indexedDbStateStore", () => {
  it("keeps a game's latest states, newest first, and lists them without loading them", async () => {
    let now = 100;
    const store = indexedDbStateStore(new IDBFactory(), () => now++);
    expect(await store.list("abc")).toEqual([]);
    expect(await store.save("abc", newState(4650))).toEqual([
      { id: 0, frame: 4650, savedAt: 100, picture: PICTURE },
    ]);
    for (let frame = 1; frame <= KEPT_STATES; frame++) {
      await store.save("abc", newState(frame));
    }
    const listed = await store.list("abc");
    expect(listed.map((state) => [state.id, state.frame, state.savedAt])).toEqual([
      [5, 5, 105],
      [4, 4, 104],
      [3, 3, 103],
      [2, 2, 102],
      [1, 1, 101],
    ]);
    expect(await store.load("abc", 3)).toMatchObject({
      romName: "game.nes",
      state: STATE,
      frame: 3,
    });
    expect(await store.load("abc", 0), "the oldest was dropped").toBeUndefined();
    expect(await store.load("def", 0)).toBeUndefined();
  });

  it("reads the one state kept before there were several as the oldest", async () => {
    const factory = new IDBFactory();
    await stored(factory, "old", { romName: "old.nes", state: STATE, frame: 12 });
    const store = indexedDbStateStore(factory, () => 500);
    expect(await store.list("old")).toEqual([
      { id: 0, frame: 12, savedAt: undefined, picture: undefined },
    ]);
    await store.save("old", newState(40));
    expect((await store.list("old")).map((state) => state.id)).toEqual([1, 0]);
    expect((await store.load("old", 0))?.romName).toBe("old.nes");
  });
});

describe("storedStates", () => {
  it("reads a state saved before frames were kept", () => {
    expect(storedStates({ romName: "old.nes", state: STATE })).toMatchObject([
      { id: 0, frame: undefined },
    ]);
  });

  it("leaves out what is not a state", () => {
    expect(storedStates({ romName: "odd.nes", state: STATE, frame: "soon" })).toEqual([]);
    expect(storedStates("odd")).toEqual([]);
    expect(storedStates(undefined)).toEqual([]);
    const good = { id: 2, romName: "a.nes", state: STATE, frame: 1, savedAt: 9, picture: PICTURE };
    expect(storedStates([{ ...good, id: "x" }, good, 4])).toEqual([good]);
  });

  it("puts the newest first", () => {
    const state = { romName: "a.nes", state: STATE, frame: 1, savedAt: 9, picture: undefined };
    const ids = storedStates([1, 3, 2].map((id) => ({ ...state, id }))).map(({ id }) => id);
    expect(ids).toEqual([3, 2, 1]);
  });
});

describe("statePicture", () => {
  it("halves the screen, each pixel the mean of four", () => {
    const picture = new Uint8ClampedArray(PICTURE_WIDTH * PICTURE_HEIGHT * 4);
    // The top-left 2×2 block: red 0, 40, 80 and 120, so 60.
    for (const [index, pixel] of [0, 1, PICTURE_WIDTH, PICTURE_WIDTH + 1].entries()) {
      picture[pixel * 4] = index * 40;
      picture[pixel * 4 + 3] = 255;
    }
    const small = statePicture(picture);
    expect(small.length).toBe(STATE_PICTURE_WIDTH * STATE_PICTURE_HEIGHT * 4);
    expect(Array.from(small.subarray(0, 8))).toEqual([60, 0, 0, 255, 0, 0, 0, 0]);
  });
});
