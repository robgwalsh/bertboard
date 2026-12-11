/**
 * Arranges Shooterland's MIDI songs for the APU (music.config.ts says how)
 * and writes games/shooterland/music.s, which the game's music engine
 * (games/shooterland/music_engine.s) plays a frame at a time.
 *
 * A channel's stream is a run of commands, each lasting some frames:
 *   $00-$7F n, d   play note n for d frames (a pitch from note_period, or
 *                  for the noise a period 0-15), starting the instrument
 *   $80 d          silence for d frames
 *   $81 d          keep the note sounding d frames more
 *   $82 i          use instrument i from here on (takes no time)
 *   $83            go back to the stream's start
 * Durations are 1-255 frames, so a longer note or rest is split in two.
 *
 * Reference: NESdev's APU pages for the pulse, triangle and noise timers
 * (https://www.nesdev.org/wiki/APU_Pulse, /APU_Triangle, /APU_Noise).
 */

import {
  INSTRUMENTS,
  type Channel,
  type InstrumentName,
  type Part,
  type Song,
} from "./music.config";
import { secondsAt, type Midi, type Note } from "./midi";

/** NTSC frames per second, and the CPU's clock. */
const FRAME_RATE = 60.0988;
const CPU_HZ = 1_789_773;
/** The lowest pulse note whose period fits 11 bits: A1, 55 Hz. */
export const LOWEST_KEY = 33;
/** The note table covers the pulses' range, and the triangle's an octave below. */
const PULSE_KEYS: readonly [number, number] = [LOWEST_KEY, 108];
const TRIANGLE_KEYS: readonly [number, number] = [LOWEST_KEY - 12, 96];
const TABLE_TOP = 120;
const BANK_SIZE = 0x2000;
const FIRST_MUSIC_SEGMENT = 0;
const MUSIC_SEGMENTS = 10;

export const NOTE = 0x00;
export const REST = 0x80;
export const TIE = 0x81;
export const INSTRUMENT = 0x82;
export const LOOP = 0x83;
const LONGEST = 255;

export const CHANNELS: readonly Channel[] = ["pulse1", "pulse2", "triangle", "noise"];
const INSTRUMENT_NAMES = Object.keys(INSTRUMENTS) as InstrumentName[];

/** A piece of a channel's line: from frame `start`, `key` (or silence), struck anew or held on. */
export interface Span {
  readonly start: number;
  readonly key: number | null;
  readonly strike: boolean;
}

export function frameAt(midi: Midi, tick: number): number {
  return Math.round(secondsAt(midi, tick) * FRAME_RATE);
}

/** The tick the song loops at: its last event, rounded up to a whole bar of 4 beats. */
export function songEnd(midi: Midi): number {
  const end = Math.max(...midi.tracks.map((t) => t.end));
  const bar = midi.division * 4;
  return Math.ceil(end / bar) * bar;
}

function choose(notes: readonly Note[], voice: Part["voice"]): Note | undefined {
  let best: Note | undefined;
  for (const n of notes) {
    if (!best || (voice === "bottom" ? n.key < best.key : n.key > best.key)) best = n;
  }
  return best;
}

/**
 * A part's single line of notes: at every moment, the chosen note of the
 * first of its tracks that has one sounding, in frames.
 */
export function line(midi: Midi, part: Part, end: number): Span[] {
  const tracks = part.tracks.map((t) => {
    const track = midi.tracks[t];
    if (!track) throw new Error(`no track ${String(t)}`);
    return track.notes.filter((n) => n.start < end && n.length > 0);
  });
  const ticks = new Set<number>([0, end]);
  for (const notes of tracks) {
    for (const n of notes) {
      ticks.add(n.start);
      ticks.add(Math.min(end, n.start + n.length));
    }
  }
  const sorted = [...ticks].sort((a, b) => a - b);
  const spans: Span[] = [];
  let previous: Note | undefined;
  for (const tick of sorted.slice(0, -1)) {
    let chosen: Note | undefined;
    for (const notes of tracks) {
      chosen = choose(
        notes.filter((n) => n.start <= tick && tick < n.start + n.length),
        part.voice,
      );
      if (chosen) break;
    }
    const start = frameAt(midi, tick);
    const span: Span = chosen
      ? { start, key: chosen.key + (part.transpose ?? 0), strike: chosen !== previous }
      : { start, key: null, strike: false };
    previous = chosen;
    // A span that starts on the frame of the one before replaces it, except
    // that a note struck within that frame still sounds, until the next.
    const last = spans.at(-1);
    if (last?.start === start) {
      if (span.key === null && last.strike) continue;
      spans[spans.length - 1] = {
        ...span,
        strike: span.strike || (last.strike && last.key === span.key),
      };
    } else if (last?.key === span.key && !span.strike) {
      continue;
    } else {
      spans.push(span);
    }
  }
  return spans;
}

/** Moves `key` by octaves into the range. */
export function fold(key: number, [low, high]: readonly [number, number]): number {
  let k = key;
  while (k < low) k += 12;
  while (k > high) k -= 12;
  return k;
}

/** The noise period (0-15, 0 the highest) a drum note plays. */
export function noisePeriod(key: number): number {
  return Math.max(1, Math.min(15, Math.round(15 - (key - 24) / 4)));
}

/** The byte that starts note `key` on `channel`. */
function noteByte(channel: Channel, key: number): number {
  switch (channel) {
    case "noise":
      return noisePeriod(key);
    case "triangle":
      return fold(key, TRIANGLE_KEYS) + 12 - LOWEST_KEY;
    default:
      return fold(key, PULSE_KEYS) - LOWEST_KEY;
  }
}

/** A channel's stream, from its spans up to the song's last frame. */
export function stream(
  channel: Channel,
  part: Part,
  spans: readonly Span[],
  last: number,
): number[] {
  const bytes = [INSTRUMENT, INSTRUMENT_NAMES.indexOf(part.instrument)];
  spans.forEach((span, i) => {
    let left = (spans[i + 1]?.start ?? last) - span.start;
    let first = true;
    while (left > 0) {
      const frames = Math.min(LONGEST, left);
      if (span.key === null) bytes.push(REST, frames);
      else if (first && span.strike) bytes.push(NOTE | noteByte(channel, span.key), frames);
      else bytes.push(TIE, frames);
      left -= frames;
      first = false;
    }
  });
  bytes.push(LOOP);
  return bytes;
}

/** Each channel's stream of a song, or null for a silent channel. */
export function arrange(song: Song, midi: Midi): (number[] | null)[] {
  const end = songEnd(midi);
  const last = frameAt(midi, end);
  return CHANNELS.map((channel) => {
    const part = song.parts[channel];
    return part ? stream(channel, part, line(midi, part, end), last) : null;
  });
}

/** The pulse timer's period for each note of the table, from LOWEST_KEY. */
export function notePeriods(): number[] {
  return Array.from({ length: TABLE_TOP - LOWEST_KEY + 1 }, (_, i) => {
    const hz = 440 * 2 ** ((i + LOWEST_KEY - 69) / 12);
    return Math.round(CPU_HZ / (16 * hz)) - 1;
  });
}

interface Placed {
  readonly label: string;
  readonly bytes: readonly number[];
  bank: number;
}

/** Puts each stream in a bank, biggest first, into the first with room. */
function pack(streams: Placed[]): void {
  const used = Array<number>(MUSIC_SEGMENTS).fill(0);
  for (const s of [...streams].sort((a, b) => b.bytes.length - a.bytes.length)) {
    const bank = used.findIndex((u) => u + s.bytes.length <= BANK_SIZE);
    if (bank < 0) throw new Error(`no bank has room for ${s.label}`);
    used[bank] = (used[bank] ?? 0) + s.bytes.length;
    s.bank = bank;
  }
}

const hex = (v: number): string => `$${v.toString(16).toUpperCase().padStart(2, "0")}`;

function byteLines(bytes: readonly number[]): string[] {
  const lines: string[] = [];
  for (let i = 0; i < bytes.length; i += 16) {
    lines.push(
      `    .byte ${bytes
        .slice(i, i + 16)
        .map(hex)
        .join(", ")}`,
    );
  }
  return lines;
}

/** games/shooterland/music.s, from each song's MIDI file. */
export function musicAsm(songs: readonly Song[], midiOf: (file: string) => Midi): string {
  const streams: Placed[] = [];
  const channels = songs.map((song) =>
    arrange(song, midiOf(song.file)).map((bytes, c) => {
      if (!bytes) return null;
      const placed = { label: `${song.name}_${CHANNELS[c] ?? ""}`, bytes, bank: 0 };
      streams.push(placed);
      return placed;
    }),
  );
  pack(streams);
  const periods = notePeriods();
  const table = (pick: (p: Placed | null) => string): string =>
    channels.map((song) => song.map(pick).join(", ")).join(", ");
  const lines = [
    "; Generated by web/src/games/shooterland/music.ts from the shooterland",
    "; package's MIDI files and music.config.ts: do not edit. The songs'",
    "; streams (music.ts says how they read), the note table and the",
    "; instruments, for music_engine.s.",
    "",
    `SONG_COUNT = ${String(songs.length)}`,
    ...songs.map((s, i) => `SONG_${s.name.toUpperCase()} = ${String(i)}`),
    `MUSIC_FIRST_BANK = 3`,
    "",
    '.segment "RODATA"',
    "; Per song, per channel (pulse 1, pulse 2, triangle, noise): the stream's",
    "; bank ($FF: the channel is silent) and address.",
    `song_bank: .byte ${table((p) => (p ? `MUSIC_FIRST_BANK + ${String(p.bank + FIRST_MUSIC_SEGMENT)}` : "$FF"))}`,
    `song_low:  .byte ${table((p) => (p ? `<${p.label}` : "0"))}`,
    `song_high: .byte ${table((p) => (p ? `>${p.label}` : "0"))}`,
    "",
    `; The pulse timer's period for each note from MIDI key ${String(LOWEST_KEY)} (A1); the`,
    "; triangle plays note n from entry n, an octave below the pulse's.",
    `note_period_low:  .byte ${periods.map((p) => hex(p & 0xff)).join(", ")}`,
    `note_period_high: .byte ${periods.map((p) => hex(p >> 8)).join(", ")}`,
    "",
    "; Instruments: the pulse's duty in bits 6-7, and the volumes from a note's",
    "; start, the last held ($FF ends them).",
    ...INSTRUMENT_NAMES.map((name, i) => `INSTRUMENT_${name.toUpperCase()} = ${String(i)}`),
    `instrument_duty: .byte ${INSTRUMENT_NAMES.map((n) => hex(INSTRUMENTS[n].duty << 6)).join(", ")}`,
    `instrument_low:  .lobytes ${INSTRUMENT_NAMES.map((n) => `volumes_${n}`).join(", ")}`,
    `instrument_high: .hibytes ${INSTRUMENT_NAMES.map((n) => `volumes_${n}`).join(", ")}`,
    ...INSTRUMENT_NAMES.map(
      (n) => `volumes_${n}: .byte ${[...INSTRUMENTS[n].volumes, 0xff].map(String).join(", ")}`,
    ),
  ];
  for (let bank = 0; bank < MUSIC_SEGMENTS; bank++) {
    const here = streams.filter((s) => s.bank === bank);
    if (here.length === 0) continue;
    lines.push("", `.segment "MUSIC${String(bank + FIRST_MUSIC_SEGMENT)}"`);
    for (const s of here) lines.push(`${s.label}:`, ...byteLines(s.bytes));
  }
  lines.push("");
  return lines.join("\n");
}
