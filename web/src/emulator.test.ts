import { readFile } from "node:fs/promises";
import { beforeAll, describe, expect, it } from "vitest";
import { PICTURE_HEIGHT, PICTURE_WIDTH, type EmulatorModule } from "./emulator";
import { loadTestModule } from "./test/wasm";
import { BACKDROP_LOOP, BACKDROP_PROGRAM, TONE_PROGRAM, nromImage } from "./test/rom";
import { AccessKind, NOT_ROM } from "./trace/events";

let wasm: EmulatorModule;

beforeAll(async () => {
  wasm = await loadTestModule();
});

describe("EmulatorModule", () => {
  it("reports the workspace version", async () => {
    const manifest = await readFile(new URL("../../Cargo.toml", import.meta.url), "utf8");
    expect(wasm.version).toBe(/^version = "(.+)"$/m.exec(manifest)?.[1]);
  });

  it("refuses files that are not ROMs", () => {
    expect(() => wasm.start(new Uint8Array([1, 2, 3]))).toThrow(/too short/);
  });
});

describe("Emulator", () => {
  it("records each frame's bus events where the beam was", () => {
    const emulator = wasm.start(nromImage(BACKDROP_PROGRAM));
    emulator.runFrame();
    emulator.runFrame();
    emulator.runFrame();
    const { events, steps, frame } = emulator.snapshot();
    emulator.free();

    expect(frame).toBe(3);
    expect(events.count).toBeGreaterThanOrEqual(29_780);
    expect(events.cycles[1]).toBe((events.cycles[0] ?? 0n) + 1n);
    const write = events.addrs.findIndex(
      (addr, i) => addr === 0x2007 && events.kinds[i] === AccessKind.Write,
    );
    expect(write).toBeGreaterThan(0);
    expect(events.data[write]).toBe(0x21);
    expect(events.scanlines[write]).toBe(241);
    expect(Math.max(...events.dots)).toBeLessThan(341);
    expect(steps.count).toBeGreaterThan(9_000);
    expect(steps.pcs[steps.count - 1]).toBe(BACKDROP_LOOP);
  });

  it("makes sound once given a sample rate", () => {
    const emulator = wasm.start(nromImage(TONE_PROGRAM));
    emulator.runFrame();
    expect(emulator.takeAudio().length, "silent until asked").toBe(0);

    emulator.setSampleRate(48_000);
    for (let i = 0; i < 6; i++) {
      emulator.runFrame();
    }
    const samples = emulator.takeAudio();
    emulator.runFrame();
    const next = emulator.takeAudio();
    emulator.free();

    expect(samples.length).toBeGreaterThan(6 * 790);
    expect(next.length, "taking clears").toBeLessThan(810);
    // A 440 Hz square wave crosses zero 880 times a second: about 15 a frame.
    const crossings = next.filter((sample, i) => i > 0 && sample >= 0 !== (next[i - 1] ?? 0) >= 0);
    expect(crossings.length).toBeGreaterThanOrEqual(12);
    expect(crossings.length).toBeLessThanOrEqual(17);
    expect(Math.max(...next)).toBeGreaterThan(0.05);
  });

  it("draws the picture as opaque RGBA", () => {
    const emulator = wasm.start(nromImage(BACKDROP_PROGRAM));
    emulator.runFrame();
    const before = emulator.snapshot().picture;
    emulator.runFrame();
    emulator.runFrame();
    emulator.runFrame();
    const after = emulator.snapshot().picture;
    emulator.free();

    expect(after.length).toBe(PICTURE_WIDTH * PICTURE_HEIGHT * 4);
    expect(after[3]).toBe(255);
    expect(Array.from(after.subarray(0, 4))).not.toEqual(Array.from(before.subarray(0, 4)));
    expect(Array.from(after.subarray(-4))).toEqual(Array.from(after.subarray(0, 4)));
  });

  it("keeps snapshots as copies", () => {
    const emulator = wasm.start(nromImage(BACKDROP_PROGRAM));
    emulator.runFrame();
    const first = emulator.snapshot();
    const cycle = first.events.cycles[0];
    emulator.runFrame();
    emulator.free();
    expect(first.events.cycles[0]).toBe(cycle);
  });

  it("steps one instruction at a time", () => {
    const emulator = wasm.start(nromImage(BACKDROP_PROGRAM));
    emulator.stepInstruction();
    emulator.stepInstruction();
    const { steps } = emulator.snapshot();
    emulator.free();
    expect(Array.from(steps.pcs)).toEqual([0x8000, 0x8003]);
  });

  it("records where reads of program ROM landed in it", () => {
    const emulator = wasm.start(nromImage(BACKDROP_PROGRAM));
    emulator.stepInstruction();
    const { events } = emulator.snapshot();
    emulator.free();
    // BIT $2002: three bytes of ROM, then the register. 16 KiB of ROM at
    // $8000 is mirrored at $C000.
    expect(Array.from(events.romOffsets)).toEqual([0, 1, 2, NOT_ROM]);
  });

  it("maps addresses to source lines and names with debug information", () => {
    const emulator = wasm.start(nromImage(BACKDROP_PROGRAM));
    emulator.loadDebugInfo(
      [
        "version\tmajor=2,minor=0",
        'file\tid=0,name="backdrop.s",size=200',
        'seg\tid=0,name="CODE",start=0x008000,size=0x0017,type=ro,ooffs=16',
        "span\tid=0,seg=0,start=0,size=3",
        "line\tid=0,file=0,line=4,span=0",
        'sym\tid=0,name="wait",val=0x8000,seg=0,type=lab',
      ].join("\n"),
    );
    expect(emulator.sourceFiles()).toEqual([{ name: "backdrop.s", size: 200, hasLines: true }]);
    expect(emulator.locate({ addr: 0x8001, romOffset: 1 })).toEqual({ file: 0, line: 4 });
    expect(emulator.locate({ addr: 0xc001, romOffset: 1 })).toEqual({ file: 0, line: 4 });
    expect(emulator.locate({ addr: 0x8003, romOffset: 3 })).toBeUndefined();
    expect(emulator.placesOf({ file: 0, line: 4 })).toEqual({
      romOffsets: [0, 1, 2],
      addresses: [],
    });
    expect(emulator.placeName({ addr: 0x8004, romOffset: 4 })).toBe("wait+4");
    expect(emulator.placeName({ addr: 0x2007, romOffset: undefined })).toBe("PPUDATA");
    expect(() => {
      emulator.loadDebugInfo("not debug info");
    }).toThrow(/not ld65 debug information/);
    emulator.free();
  });
});
