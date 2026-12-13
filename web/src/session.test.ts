import { unzipSync } from "fflate";
import { beforeAll, describe, expect, it } from "vitest";
import type { EmulatorModule } from "./emulator";
import { loadTestModule } from "./test/wasm";
import type { OpenedFile } from "./files";
import { SAVE_INTERVAL_MS, romKey } from "./saves";
import { DEFAULT_BINDINGS, DEFAULT_KEYBOARD, keysFor, serializeBindings } from "./input/bindings";
import { Button } from "./input/buttons";
import { KEYBOARD, NO_DEVICE } from "./input/players";
import { BINDINGS_KEY, Session } from "./session";
import { AccessKind } from "./trace/events";
import { FakePlatform, fakePad } from "./test/platform";
import { BACKDROP_PROGRAM, TONE_PROGRAM, nromImage } from "./test/rom";

let wasm: EmulatorModule;

beforeAll(async () => {
  wasm = await loadTestModule();
});

function opened(path: string, contents: Uint8Array<ArrayBuffer> | string): OpenedFile {
  const file = new File([contents], path.slice(path.lastIndexOf("/") + 1));
  return { file, path, size: file.size };
}

const SOURCE = "; backdrop\nwait1: bit $2002\n";

const DEBUG_INFO = [
  "version\tmajor=2,minor=0",
  `file\tid=0,name="backdrop.s",size=${String(SOURCE.length)}`,
  'file\tid=1,name="lib.s",size=10',
  'seg\tid=0,name="CODE",start=0x008000,size=0x0024,type=ro,ooffs=16',
  "span\tid=0,seg=0,start=0,size=3",
  "line\tid=0,file=0,line=2,span=0",
  "line\tid=1,file=1,line=1",
].join("\n");

/** Counts frames in battery-backed RAM: waits for vertical blank, then increments $6000. */
const SAVE_COUNTER: readonly number[] = [
  [0x2c, 0x02, 0x20], // wait: BIT PPUSTATUS
  [0x10, 0xfb], //       BPL wait
  [0xee, 0x00, 0x60], // INC $6000
  [0x4c, 0x00, 0x80], // JMP wait
].flat();

/** {@link SAVE_COUNTER} on a cartridge with a battery. */
function batteryImage(): Uint8Array<ArrayBuffer> {
  const image = nromImage(SAVE_COUNTER);
  image[6] = (image[6] ?? 0) | 0b0000_0010;
  return image;
}

/** Refreshes the display `frames` times, a frame apart, from `start`; returns the time after. */
function runFrames(platform: FakePlatform, start: number, frames: number): number {
  let time = start;
  for (let i = 0; i < frames; i++) {
    platform.refresh(time);
    time += 1000 / 60;
  }
  return time;
}

/** The device of the pad in slot `index`. */
function pad(index: number) {
  return { kind: "pad", index } as const;
}

/** Lets the stores' promises, such as a state being saved, finish. */
function settled(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

function started(): { session: Session; platform: FakePlatform } {
  const platform = new FakePlatform();
  return { session: new Session(wasm, platform), platform };
}

describe("Session", () => {
  it("loads a program and runs it at the display's pace", async () => {
    const { session, platform } = started();
    const changes: string[] = [];
    session.subscribe(() => changes.push(session.getState().status));

    await session.open([opened("game.nes", nromImage(BACKDROP_PROGRAM))]);
    expect(session.getState()).toMatchObject({ status: "running", error: undefined });
    expect(session.getState().program?.romName).toBe("game.nes");

    platform.refresh(0);
    expect(session.getState().snapshot?.frame).toBe(1);
    platform.refresh(1000 / 60);
    expect(session.getState().snapshot?.frame).toBe(2);
    expect(session.getState().summary?.categories.length).toBe(
      session.getState().snapshot?.events.count,
    );
    expect(session.getState().fps).toBe(2);
    expect(changes).toContain("running");
    session.dispose();
  });

  it("steps and selects events while paused", async () => {
    const { session, platform } = started();
    await session.open([opened("game.nes", nromImage(BACKDROP_PROGRAM))]);
    platform.refresh(0);
    session.pause();
    expect(platform.waiting).toBe(false);
    const { snapshot, selected } = session.getState();
    expect(selected).toBe((snapshot?.events.count ?? 0) - 1);

    session.stepInstruction();
    expect(session.getState().snapshot?.steps.count).toBe(1);
    session.stepFrame();
    expect(session.getState().snapshot?.frame).toBe(2);

    session.select(5);
    expect(session.getState().selected).toBe(5);
    session.select(1e9);
    expect(session.getState().selected).toBe((session.getState().snapshot?.events.count ?? 0) - 1);

    session.play();
    expect(session.getState()).toMatchObject({ status: "running", selected: undefined });
    session.select(5);
    expect(session.getState().selected).toBeUndefined();
    session.dispose();
  });

  it("reads the source the debug information names", async () => {
    const { session } = started();
    await session.open([
      opened("CH/game.nes", nromImage(BACKDROP_PROGRAM)),
      opened("CH/game.dbg", DEBUG_INFO),
      opened("CH/backdrop.s", SOURCE),
    ]);
    const program = session.getState().program;
    expect(program?.files.map((file) => file.name)).toEqual(["backdrop.s", "lib.s"]);
    expect(program?.sources[0]?.[1]).toBe("wait1: bit $2002");
    expect(program?.sources[1]).toBeUndefined();
    expect(program?.warnings).toEqual(["Source not found: lib.s."]);
    expect(session.locate({ addr: 0x8001, romOffset: 1 })).toEqual({ file: 0, line: 2 });
    expect(session.placeName({ addr: 0x2002, romOffset: undefined })).toBe("PPUSTATUS");
    session.dispose();
  });

  it("keeps a battery-backed game's save in the browser, and restores it", async () => {
    const { session, platform } = started();
    await session.open([opened("saver.nes", batteryImage())]);
    expect(session.getState().program?.cartridge.battery).toBe(true);
    // Saved at the first change, then not again until the interval passes.
    let time = runFrames(platform, 0, 30);
    expect(platform.saves.saves).toBe(1);
    time = runFrames(platform, time, (SAVE_INTERVAL_MS * 60) / 1000);
    expect(platform.saves.saves).toBe(2);
    session.pause();
    expect(platform.saves.saves).toBe(3);
    const key = await romKey(batteryImage());
    const frames = platform.saves.games.get(key)?.ram[0] ?? 0;
    expect(frames).toBeGreaterThan(100);
    session.dispose();

    // Under another name, the same game finds its save and carries on.
    const again = new Session(wasm, platform);
    await again.open([opened("renamed.nes", batteryImage())]);
    runFrames(platform, time, 10);
    again.pause();
    const after = platform.saves.games.get(key)?.ram[0] ?? 0;
    expect(after).toBeGreaterThan(frames);
    expect(after).toBeLessThanOrEqual(frames + 10);
    again.dispose();
  });

  it("moves saves in and out as .sav files, and erases them", async () => {
    const { session, platform } = started();
    const key = await romKey(batteryImage());
    const sav = new Uint8Array(0x2000);
    sav[0] = 200;
    // Opened with its ROM, a .sav becomes the game's save.
    await session.open([opened("saver.nes", batteryImage()), opened("saver.sav", sav)]);
    expect(platform.saves.games.get(key)?.ram[0]).toBe(200);
    let time = runFrames(platform, 0, 5);
    const exported = session.saveFile();
    expect(exported?.name).toBe("saver.sav");
    expect(exported?.bytes[0]).toBeGreaterThan(200);

    // Opened alone while the game runs, it replaces the save and restarts the game.
    sav[0] = 7;
    await session.open([opened("other.sav", sav)]);
    expect(session.saveFile()?.bytes[0]).toBe(7);
    expect(session.getState().snapshot).toBeUndefined();

    await session.open([opened("wrong.sav", new Uint8Array(16))]);
    expect(session.getState().error).toBe(
      "wrong.sav was not loaded: it is 16 bytes, but the cartridge's battery-backed RAM is 8192.",
    );

    // Erased, the game restarts with blank RAM, and the next save starts afresh.
    time = runFrames(platform, time, 3);
    await session.eraseSave();
    expect(platform.saves.games.has(key)).toBe(false);
    expect(session.saveFile()?.bytes[0]).toBe(0);
    runFrames(platform, time, 3);
    session.pause();
    expect(platform.saves.games.get(key)?.ram[0]).toBeLessThan(5);
    session.dispose();
  });

  it("says when a .sav has no game to go to", async () => {
    const { session } = started();
    await session.open([opened("lonely.sav", new Uint8Array(0x2000))]);
    expect(session.getState().error).toBe(
      "lonely.sav is a battery save: open it with its ROM, or while a game with a battery runs.",
    );
    await session.open([opened("game.nes", nromImage(BACKDROP_PROGRAM)), opened("game.sav", "x")]);
    expect(session.getState().program?.warnings).toEqual([
      "game.sav was not loaded: game.nes's cartridge has no battery.",
    ]);
    session.dispose();
  });

  it("presses reset, restarting the game from its vector and keeping RAM", async () => {
    const { session, platform } = started();
    await session.open([opened("saver.nes", batteryImage())]);
    const time = runFrames(platform, 0, 5);
    session.pause();
    session.reset();
    const events = session.getState().snapshot?.events;
    const count = events?.count ?? 0;
    expect([events?.addrs[count - 2], events?.addrs[count - 1]]).toEqual([0xfffc, 0xfffd]);
    expect(session.getState().selected).toBe(count - 1);
    session.play();
    runFrames(platform, time, 5);
    session.pause();
    const frames = platform.saves.games.get(await romKey(batteryImage()))?.ram[0] ?? 0;
    expect(frames).toBeGreaterThan(5);
    session.dispose();
  });

  it("steps back a frame, running it again with every cycle recorded", async () => {
    const { session, platform } = started();
    await session.open([opened("saver.nes", batteryImage())]);
    runFrames(platform, 0, 3);
    session.pause();
    session.stepFrame();
    const before = session.getState().snapshot;
    session.stepFrame();
    expect(session.getState().history).toBe(4);

    session.stepBack();
    const back = session.getState().snapshot;
    expect(back?.frame).toBe(before?.frame);
    expect(back?.events.count).toBeGreaterThan(0);
    expect(back?.events.addrs).toEqual(before?.events.addrs);
    expect(back?.picture).toEqual(before?.picture);
    expect(session.getState().history).toBe(3);
    expect(session.getState().selected).toBe((back?.events.count ?? 0) - 1);
    session.dispose();
  });

  it("runs backwards while rewinding, as far back as it remembers", async () => {
    const { session, platform } = started();
    await session.open([opened("saver.nes", batteryImage())]);
    let time = runFrames(platform, 0, 10);
    expect(session.getState().snapshot?.frame).toBe(10);

    session.startRewind();
    expect(session.getState().rewinding).toBe(true);
    const played = platform.audio.played.length;
    time = runFrames(platform, time, 4);
    expect(session.getState().snapshot?.frame).toBe(6);
    expect(platform.audio.played.length).toBe(played);
    time = runFrames(platform, time, 20);
    expect(session.getState().snapshot?.frame).toBe(1);

    session.stopRewind();
    runFrames(platform, time, 2);
    expect(session.getState()).toMatchObject({ rewinding: false, status: "running" });
    expect(session.getState().snapshot?.frame).toBe(3);
    session.dispose();
  });

  it("keeps a game's latest states, to load later or on another visit", async () => {
    const { session, platform } = started();
    await session.open([opened("saver.nes", batteryImage())]);
    const frames = () => session.getState().savedStates.map((state) => state.frame);
    let time = runFrames(platform, 0, 5);
    expect(session.getState().savedStates).toEqual([]);
    platform.states.now = 1000;
    await session.saveState();
    expect(session.getState().savedStates).toEqual([
      { id: 0, frame: 5, savedAt: 1000, picture: expect.any(Uint8ClampedArray) as unknown },
    ]);
    time = runFrames(platform, time, 5);
    expect(session.getState().snapshot?.frame).toBe(10);

    await session.loadState();
    expect(session.getState().snapshot?.frame).toBe(5);
    expect(session.getState().history).toBe(0);
    time = runFrames(platform, time, 1);
    expect(session.getState().snapshot?.frame).toBe(6);

    // Each save is kept as the newest, up to five, the oldest dropped.
    for (let saves = 0; saves < 5; saves++) {
      time = runFrames(platform, time, 1);
      await session.saveState();
    }
    expect(frames()).toEqual([11, 10, 9, 8, 7]);
    const third = session.getState().savedStates[2];
    await session.loadState(third?.id);
    expect(session.getState().snapshot?.frame).toBe(9);
    session.dispose();

    const later = new Session(wasm, platform);
    await later.open([opened("renamed.nes", batteryImage())]);
    expect(later.getState().savedStates.map((state) => state.frame)).toEqual([11, 10, 9, 8, 7]);
    later.dispose();
  });

  it("gives out the ROM, and the saved states, as files", async () => {
    const { session, platform } = started();
    expect(session.romFile()).toBeUndefined();
    expect(await session.statesFile()).toBeUndefined();

    await session.open([opened("roms/saver.nes", batteryImage())]);
    expect(session.romFile()).toEqual({ name: "saver.nes", bytes: batteryImage() });
    const time = runFrames(platform, 0, 3);
    expect(await session.statesFile(), "none is saved yet").toBeUndefined();

    platform.states.now = Date.UTC(2026, 0, 1);
    await session.saveState();
    const kept = () => platform.states.states.get(session.getState().program?.key ?? "") ?? [];
    const [first] = kept();
    expect(await session.statesFile()).toEqual({ name: "saver.state", bytes: first?.state });

    runFrames(platform, time, 3);
    await session.saveState();
    const file = await session.statesFile();
    expect(file?.name).toBe("saver-states.zip");
    expect(unzipSync(file?.bytes ?? new Uint8Array()), "numbered from the oldest").toEqual({
      "saver-1.state": first?.state,
      "saver-2.state": kept()[0]?.state,
    });

    platform.states.load = () => Promise.reject(new Error("the disk is gone"));
    expect(await session.statesFile()).toBeUndefined();
    expect(session.getState().error).toBe("The saved states could not be read: the disk is gone");
    session.close();
    expect(session.romFile()).toBeUndefined();
    session.dispose();
  });

  it("says why a saved state cannot be loaded", async () => {
    const { session, platform } = started();
    await session.open([opened("saver.nes", batteryImage())]);
    await session.loadState();
    expect(session.getState().error).toBe("No state is saved for this game.");

    platform.states.states.set(await romKey(batteryImage()), [
      {
        id: 0,
        romName: "saver.nes",
        state: Uint8Array.of(1, 2, 3),
        frame: undefined,
        savedAt: undefined,
        picture: undefined,
      },
    ]);
    await session.loadState(0);
    expect(session.getState().error).toMatch(/^The saved state was not loaded: /);
    await session.loadState(7);
    expect(session.getState().error).toBe("That state is no longer kept.");
    session.dispose();
  });

  it("explains a pixel of the picture shown by running its frame again", async () => {
    const { session, platform } = started();
    await session.open([opened("game.nes", nromImage(BACKDROP_PROGRAM))]);
    runFrames(platform, 0, 4);
    session.pause();
    const snapshot = session.getState().snapshot;
    if (snapshot === undefined) {
      throw new Error("no picture");
    }
    const explanation = session.explainPixel(snapshot, 100, 50);
    expect(explanation).toMatchObject({
      kind: "explained",
      origin: { x: 100, y: 50, source: "rendering-off", paletteAddress: 0x3f00, colour: 0x21 },
    });
    const [red, green, blue] = session.palette[0x21] ?? [];
    const offset = (50 * 256 + 100) * 4;
    expect(Array.from(snapshot.picture.slice(offset, offset + 3))).toEqual([red, green, blue]);
    // The STA PPUDATA at $8016 wrote the backdrop colour.
    expect(session.vramWriter(0x3f00)).toEqual({ addr: 0x8016, romOffset: 0x16 });
    expect(session.vramWriter(0x3f10)).toEqual({ addr: 0x8016, romOffset: 0x16 });
    expect(session.vramWriter(0x2000)).toBeUndefined();

    await session.saveState();
    await session.loadState();
    const loaded = session.getState().snapshot;
    if (loaded === undefined) {
      throw new Error("no picture");
    }
    expect(session.explainPixel(loaded, 100, 50)).toMatchObject({ kind: "unknown" });
    session.dispose();
  });

  it("reads the chips at any event of the recording without disturbing the console", async () => {
    const { session, platform } = started();
    await session.open([opened("tone.nes", nromImage(TONE_PROGRAM))]);
    runFrames(platform, 0, 1);
    session.pause();
    const snapshot = session.getState().snapshot;
    if (snapshot === undefined) {
      throw new Error("no recording");
    }
    const { events } = snapshot;
    const writeTo = (addr: number): number => {
      const index = Array.from(events.addrs).findIndex(
        (at, i) => at === addr && events.kinds[i] === AccessKind.Write,
      );
      expect(index).toBeGreaterThanOrEqual(0);
      return index;
    };
    const period = (index: number) => {
      const reading = session.chipStateAt(snapshot, index);
      if (reading.kind !== "read") {
        throw new Error(reading.reason);
      }
      return reading.chips.apu.pulse[0]?.timerPeriod;
    };
    expect(period(writeTo(0x4000))).toBe(0);
    expect(period(writeTo(0x4002))).toBe(0xfd);
    const newest = session.chipStateAt(snapshot, events.count - 1);
    expect(newest).toEqual({ kind: "read", chips: snapshot.chips });
    expect(snapshot.chips.apu.pulse[0]?.envelope).toMatchObject({
      constant: true,
      looping: true,
      parameter: 15,
    });

    session.stepFrame();
    expect(session.chipStateAt(snapshot, 0)).toMatchObject({ kind: "unknown" });
    session.dispose();
  });

  it("keeps the picked pixel within the picture, forgets it when asked, and for another game", async () => {
    const { session } = started();
    await session.open([opened("game.nes", nromImage(BACKDROP_PROGRAM))]);
    session.pickPixel(300, -4);
    expect(session.getState().pixel).toEqual({ x: 255, y: 0 });
    session.pickPixel(12.4, 100.6);
    expect(session.getState().pixel).toEqual({ x: 12, y: 101 });
    session.forgetPixel();
    expect(session.getState().pixel).toBeUndefined();
    session.pickPixel(12, 101);

    await session.open([opened("other.nes", nromImage(BACKDROP_PROGRAM))]);
    expect(session.getState().pixel).toBeUndefined();
    session.dispose();
  });

  it("starts a game without a save that does not fit, and says so", async () => {
    const { session, platform } = started();
    platform.saves.games.set(await romKey(batteryImage()), {
      romName: "saver.nes",
      ram: new Uint8Array(3),
    });
    await session.open([opened("saver.nes", batteryImage())]);
    expect(session.getState().program?.warnings).toEqual([
      expect.stringMatching(/^saver\.nes: the save kept in this browser could not be loaded/),
    ]);
    session.dispose();
  });

  it("reports files it cannot run", async () => {
    const { session } = started();
    await session.open([opened("notes.txt", "hello")]);
    expect(session.getState().error).toBe("No .nes file among the files opened.");
    await session.open([opened("bad.nes", "hello")]);
    expect(session.getState().error).toMatch(/^bad\.nes: .*too short/);
    expect(session.getState().errorMapper).toBeUndefined();
    expect(session.getState().status).toBe("empty");
  });

  it("names the board of a ROM it cannot run, until the error goes", async () => {
    const { session } = started();
    const mmc5 = nromImage(BACKDROP_PROGRAM);
    mmc5[6] = ((mmc5[6] ?? 0) & 0x0f) | 0x50;
    await session.open([opened("castlevania3.nes", mmc5)]);
    expect(session.getState().error).toMatch(/^castlevania3\.nes: mapper 5 is not supported/);
    expect(session.getState().errorMapper).toBe(5);
    await session.open([opened("game.nes", nromImage(BACKDROP_PROGRAM))]);
    expect(session.getState().error).toBeUndefined();
    expect(session.getState().errorMapper).toBeUndefined();
  });

  it("plays the console's sound while running, at the sound card's rate", async () => {
    const { session, platform } = started();
    await session.open([opened("game.nes", nromImage(BACKDROP_PROGRAM))]);
    expect(platform.audio).toMatchObject({ resumed: true, volume: 0.5 });

    platform.refresh(0);
    platform.refresh(1000 / 60);
    expect(platform.audio.played.length).toBe(2);
    const second = platform.audio.played[1]?.length ?? 0;
    expect(second).toBeGreaterThan(790);
    expect(second).toBeLessThan(810);

    session.pause();
    session.stepFrame();
    expect(platform.audio.played.length, "stepping is silent").toBe(2);

    session.dispose();
    expect(platform.audio.closed).toBe(true);
  });

  it("sets the volume and mutes", async () => {
    const { session, platform } = started();
    await session.open([opened("game.nes", nromImage(BACKDROP_PROGRAM))]);
    session.setVolume(2);
    expect(session.getState().volume).toBe(1);
    expect(platform.audio.volume).toBe(1);
    session.toggleMute();
    expect(session.getState().muted).toBe(true);
    expect(platform.audio.volume).toBe(0);
    session.toggleMute();
    expect(platform.audio.volume).toBe(1);

    // Turned down to nothing it mutes, keeping the volume; turned up it plays again.
    session.setVolume(-1);
    expect(session.getState()).toMatchObject({ volume: 1, muted: true });
    expect(platform.audio.volume).toBe(0);
    session.setVolume(0.25);
    expect(session.getState()).toMatchObject({ volume: 0.25, muted: false });
    expect(platform.audio.volume).toBe(0.25);
    session.dispose();
  });

  it("runs silently, and says why, when there is no sound card", async () => {
    const { session, platform } = started();
    platform.audioError = new Error("no output device");
    await session.open([opened("game.nes", nromImage(BACKDROP_PROGRAM))]);
    expect(session.getState().status).toBe("running");
    expect(session.getState().program?.warnings).toEqual([
      "Sound is unavailable: no output device",
    ]);
    platform.refresh(0);
    expect(platform.audio.played).toEqual([]);
    session.dispose();
  });

  it("holds a console switched on and never run until a program opens", async () => {
    const { session } = started();
    const { exhibit, status, program } = session.getState();
    expect(status).toBe("empty");
    expect(program).toBeUndefined();
    expect(exhibit?.snapshot.events.count, "no data has flowed").toBe(0);
    expect(exhibit?.snapshot.frame).toBe(0);
    expect(exhibit?.cartridge.board).toBe("NROM");
    expect(exhibit?.traffic.prgReads).toBe(0);

    await session.open([opened("game.nes", nromImage(BACKDROP_PROGRAM))]);
    expect(session.getState().exhibit, "opening a program leaves the explorer").toBeUndefined();
    session.dispose();
  });

  it("closes the program, saving its game, and keeps the volume and the bindings", async () => {
    const { session, platform } = started();
    await session.open([opened("saver.nes", batteryImage())]);
    // Saved at the first change; the frames after wait for the interval.
    runFrames(platform, 0, 30);
    expect(platform.saves.saves).toBe(1);
    session.setVolume(0.25);
    session.close();
    expect(platform.saves.saves, "the game is saved as it closes").toBe(2);
    const state = session.getState();
    expect(state.status).toBe("empty");
    expect(state.program).toBeUndefined();
    expect(state.snapshot).toBeUndefined();
    expect(state.volume).toBe(0.25);
    expect(state.bindings).toBe(DEFAULT_BINDINGS);
    // Nothing runs on: the display's next refresh draws no frame.
    platform.refresh(1000);
    expect(session.getState().snapshot).toBeUndefined();

    // Nothing open: the home page's console is switched on again, afresh.
    expect(state.exhibit?.snapshot.events.count).toBe(0);
    session.close();
    expect(session.getState().exhibit).not.toBe(state.exhibit);
    session.dispose();
  });

  it("claims only the keys that are bound", () => {
    const { session } = started();
    expect(session.keyDown("KeyX")).toBe(true);
    expect(session.keyDown("KeyQ")).toBe(false);
    expect(session.keyUp("KeyX")).toBe(true);
  });
});

describe("Session's controls", () => {
  /**
   * A session running a program, with `frame()` to run it for a frame and
   * return the buttons the controllers held.
   */
  async function playing() {
    const { session, platform } = started();
    await session.open([opened("game.nes", nromImage(BACKDROP_PROGRAM))]);
    let time = 0;
    const frame = () => {
      platform.refresh(time);
      time += 1000 / 60;
      return session.getState().snapshot?.buttons;
    };
    return { session, platform, frame };
  }

  it("gives the first pad to player 1 and the second to player 2", async () => {
    const { session, platform, frame } = await playing();
    platform.connect(fakePad(0, [9]));
    platform.connect(fakePad(1, [1], [-1, 0, 0, 0]));
    expect(session.getState().devices).toEqual({ 1: pad(0), 2: pad(1) });
    expect(frame()).toEqual([Button.Start, Button.A | Button.Left]);
    session.dispose();
  });

  it("gives player 2 the keyboard when player 1 has the only pad", async () => {
    const { session, platform, frame } = await playing();
    platform.connect(fakePad(0, [9]));
    session.keyDown("KeyX");
    expect(frame()).toEqual([Button.Start, Button.A]);
    session.dispose();
  });

  it("lets the user choose each player's device, trading one the other player has", async () => {
    const { session, platform, frame } = await playing();
    platform.connect(fakePad(0, [9]));
    session.keyDown("KeyX");
    session.setDevice(2, pad(0));
    expect(session.getState().devices).toEqual({ 1: KEYBOARD, 2: pad(0) });
    expect(frame()).toEqual([Button.A, Button.Start]);
    session.setDevice(2, NO_DEVICE);
    expect(frame()).toEqual([Button.A, 0]);

    platform.disconnect(0);
    expect(session.getState().pads).toEqual([]);
    expect(session.getState().devices).toEqual({ 1: KEYBOARD, 2: NO_DEVICE });
    session.dispose();
  });

  it("forgets the choice of a pad that is unplugged", async () => {
    const { session, platform } = await playing();
    platform.connect(fakePad(0));
    platform.connect(fakePad(1));
    session.setDevice(1, pad(1));
    expect(session.getState().devices).toEqual({ 1: pad(1), 2: pad(0) });
    platform.disconnect(1);
    expect(session.getState().devices).toEqual({ 1: KEYBOARD, 2: pad(0) });
    session.dispose();
  });

  it("refuses to bind the keys that move between controls", () => {
    const { session } = started();
    expect(session.bindKey("Tab", "A")).toBe(false);
    expect(session.getState().bindings).toBe(DEFAULT_BINDINGS);
  });

  it("plays every pad through the controller scheme", async () => {
    const { session, platform, frame } = await playing();
    platform.connect(fakePad(0, [5], [], { id: "Odd pad", mapping: "" }));
    session.bindControl({ kind: "button", index: 5 }, "Select");
    expect(frame()).toEqual([Button.Select, 0]);
    session.dispose();
  });

  it("keeps the bindings between visits and across programs", async () => {
    const { session, platform } = await playing();
    session.bindKey("KeyK", "Mute");
    await session.open([opened("other.nes", nromImage(BACKDROP_PROGRAM))]);
    expect(keysFor(session.getState().bindings, "Mute")).toEqual(["KeyK"]);
    session.dispose();

    const again = new Session(wasm, platform);
    expect(keysFor(again.getState().bindings, "Mute")).toEqual(["KeyK"]);
    again.resetKeyboard();
    expect(again.getState().bindings.keyboard).toBe(DEFAULT_KEYBOARD);
    expect(platform.settings.read(BINDINGS_KEY)).toBe(serializeBindings(DEFAULT_BINDINGS));
  });

  it("does the emulator's keys whoever the keyboard plays for", async () => {
    const { session, platform, frame } = await playing();
    platform.connect(fakePad(0));
    platform.connect(fakePad(1));
    expect(session.keyDown("KeyX")).toBe(true);
    expect(session.keyDown("KeyM")).toBe(true);
    expect(session.getState().muted).toBe(true);
    expect(session.keyDown("KeyM", true), "a repeat is still claimed").toBe(true);
    expect(session.getState().muted, "but acts only once").toBe(true);
    expect(frame()).toEqual([0, 0]);
    session.dispose();
  });

  it("saves and loads states with a pad's bumpers, once per press", async () => {
    const { session, platform, frame } = await playing();
    frame();
    platform.connect(fakePad(0, [5]));
    frame();
    await settled();
    const frames = () => session.getState().savedStates.map((state) => state.frame);
    expect(frames()).toEqual([1]);
    frame();
    frame();
    await settled();
    expect(frames(), "held, it saved once").toEqual([1]);

    platform.connect(fakePad(0, [4]));
    frame();
    await settled();
    expect(session.getState().snapshot?.frame).toBe(1);
    session.dispose();
  });

  it("steps the speed with a pad's triggers, and runs at it", async () => {
    const { session, platform, frame } = await playing();
    frame();
    platform.connect(fakePad(0, [7]));
    frame();
    expect(session.getState().speed).toBe(2);
    platform.connect(fakePad(0));
    frame();
    platform.connect(fakePad(0, [7]));
    frame();
    expect(session.getState().speed).toBe(4);
    const before = session.getState().snapshot?.frame ?? 0;
    frame();
    expect(session.getState().speed, "held, it stepped once").toBe(4);
    expect(session.getState().snapshot?.frame).toBe(before + 4);
    const played = platform.audio.played.length;
    frame();
    expect(platform.audio.played.length, "fast forward is silent").toBe(played);

    platform.connect(fakePad(0, [6]));
    frame();
    expect(session.getState().speed).toBe(2);
    session.dispose();
  });

  it("rewinds at the speed chosen, then runs forwards when the history runs out", async () => {
    const { session, platform } = started();
    await session.open([opened("saver.nes", batteryImage())]);
    let time = runFrames(platform, 0, 10);
    session.setSpeed(-2);
    const played = platform.audio.played.length;
    time = runFrames(platform, time, 2);
    expect(session.getState().snapshot?.frame).toBe(6);
    expect(platform.audio.played.length).toBe(played);
    time = runFrames(platform, time, 3);
    expect(session.getState().snapshot?.frame).toBe(1);
    expect(session.getState().speed).toBe(-2);
    time = runFrames(platform, time, 1);
    expect(session.getState().speed).toBe(1);
    runFrames(platform, time, 1);
    expect(session.getState().snapshot?.frame).toBe(2);
    session.dispose();
  });

  it("acts on a pad's controls while paused", async () => {
    const { session, platform, frame } = await playing();
    platform.connect(fakePad(0));
    session.bindControl({ kind: "button", index: 16 }, "Pause");
    frame();
    session.pause();
    expect(platform.waiting, "the pads are still watched").toBe(true);
    const paused = session.getState().snapshot?.frame;
    platform.connect(fakePad(0, [7]));
    frame();
    expect(session.getState()).toMatchObject({ status: "paused", speed: 2 });
    expect(session.getState().snapshot?.frame).toBe(paused);

    platform.connect(fakePad(0, [16]));
    frame();
    expect(session.getState().status).toBe("running");
    session.dispose();
  });

  it("keeps the pads from acting while their controls are being bound", async () => {
    const { session, platform, frame } = await playing();
    session.holdPads(true);
    platform.connect(fakePad(0, [1, 5]));
    expect(frame()).toEqual([0, 0]);
    await settled();
    expect(session.getState().savedStates).toEqual([]);
    session.holdPads(false);
    session.dispose();
  });

  it("lists the pads already connected when it starts", () => {
    const platform = new FakePlatform();
    platform.connect(fakePad(2));
    const session = new Session(wasm, platform);
    expect(session.getState().pads).toEqual([{ index: 2, id: "Test pad", standard: true }]);
    expect(session.getState().devices).toEqual({ 1: pad(2), 2: KEYBOARD });
    expect(session.readPad(2)?.id).toBe("Test pad");
    expect(session.readPad(0)).toBeUndefined();
  });
});
