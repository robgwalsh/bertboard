import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { parseMidi, secondsAt, type Midi } from "./midi";
import { SONGS } from "./music.config";
import {
  INSTRUMENT,
  LOOP,
  LOWEST_KEY,
  REST,
  TIE,
  fold,
  line,
  musicAsm,
  notePeriods,
  stream,
} from "./music";

const require = createRequire(import.meta.url);

function packageMidi(file: string): Midi {
  const path = require.resolve(`shooterland/assets/music/${file}`);
  return parseMidi(new Uint8Array(readFileSync(path)));
}

/** A MIDI file: a header, then each track's bytes wrapped in an MTrk chunk. */
function smf(division: number, tracks: readonly number[][]): Uint8Array {
  const long = (v: number): number[] => [v >>> 24, (v >> 16) & 255, (v >> 8) & 255, v & 255];
  return new Uint8Array([
    ...[0x4d, 0x54, 0x68, 0x64, ...long(6), 0, 1, 0, tracks.length, division >> 8, division & 255],
    ...tracks.flatMap((t) => [0x4d, 0x54, 0x72, 0x6b, ...long(t.length), ...t]),
  ]);
}

/** 120 ticks a beat at 125 bpm (480000 us), so 120 ticks are 0.48 s: 28.8 frames. */
const TEMPO = [0, 0xff, 0x51, 3, 0x07, 0x53, 0x00, 0, 0xff, 0x2f, 0];

describe("parseMidi", () => {
  it("reads notes through running status and note-ons of velocity 0", () => {
    const midi = parseMidi(
      smf(120, [
        TEMPO,
        [0, 0x90, 60, 100, 120, 60, 0, 0, 64, 90, 60, 0x80, 64, 0, 0, 0xff, 0x2f, 0],
      ]),
    );
    expect(midi.tracks[1]?.notes).toEqual([
      { start: 0, length: 120, key: 60, velocity: 100 },
      { start: 120, length: 60, key: 64, velocity: 90 },
    ]);
    expect(midi.tempos).toEqual([{ tick: 0, microseconds: 480_000 }]);
    expect(secondsAt(midi, 240)).toBeCloseTo(0.96);
  });
});

describe("line", () => {
  const midi = parseMidi(
    smf(120, [
      TEMPO,
      // A chord of 60 and 67 for a beat, then nothing.
      [0, 0x90, 60, 100, 0, 67, 100, 120, 60, 0, 0, 67, 0, 0, 0xff, 0x2f, 0],
      // 48 for two beats (240 ticks: a two-byte delta).
      [0, 0x90, 48, 100, 0x81, 0x70, 48, 0, 0, 0xff, 0x2f, 0],
    ]),
  );

  it("plays the first track's chosen voice, then strikes the next track's", () => {
    expect(line(midi, { tracks: [1, 2], instrument: "lead", voice: "top" }, 240)).toEqual([
      { start: 0, key: 67, strike: true },
      { start: 29, key: 48, strike: true },
    ]);
    expect(line(midi, { tracks: [1], instrument: "lead", voice: "bottom" }, 240)).toEqual([
      { start: 0, key: 60, strike: true },
      { start: 29, key: null, strike: false },
    ]);
  });

  it("writes long notes as a note and ties, and rests, and loops", () => {
    const part = { tracks: [2], instrument: "bass", transpose: 12 } as const;
    const spans = [
      { start: 0, key: 48, strike: true },
      { start: 300, key: null, strike: false },
    ];
    expect(stream("triangle", part, spans, 310)).toEqual([
      INSTRUMENT,
      4,
      48 + 12 - LOWEST_KEY,
      255,
      TIE,
      45,
      REST,
      10,
      LOOP,
    ]);
  });
});

describe("notes", () => {
  it("folds keys into a channel's range by octaves", () => {
    expect(fold(20, [33, 108])).toBe(44);
    expect(fold(120, [33, 108])).toBe(108);
  });

  it("tunes A4 to the pulse period NESdev gives (253)", () => {
    expect(notePeriods()[69 - LOWEST_KEY]).toBe(253);
  });
});

describe("music.s", () => {
  it("is generated from the package's MIDI files", async () => {
    await expect(musicAsm(SONGS, packageMidi)).toMatchFileSnapshot(
      "../../../../games/shooterland/music.s",
    );
  });
});
