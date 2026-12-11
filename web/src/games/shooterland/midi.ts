/**
 * A reader for Standard MIDI Files, enough for Shooterland's music: the
 * header, each track's notes (as start, length, key and velocity) and the
 * tempo map. Running status, meta events and system exclusive messages are
 * understood; every other message is skipped by its length.
 *
 * Reference: the MIDI Association's Standard MIDI Files 1.0 specification
 * (https://midi.org/standard-midi-files).
 */

/** A note: when it starts and how long it lasts, in ticks. */
export interface Note {
  readonly start: number;
  readonly length: number;
  readonly key: number;
  readonly velocity: number;
}

export interface Track {
  readonly notes: readonly Note[];
  /** The tick of the track's last event. */
  readonly end: number;
}

/** A tempo change: from `tick` on, a quarter note lasts `microseconds`. */
export interface Tempo {
  readonly tick: number;
  readonly microseconds: number;
}

export interface Midi {
  /** Ticks per quarter note. */
  readonly division: number;
  readonly tracks: readonly Track[];
  readonly tempos: readonly Tempo[];
}

const DEFAULT_TEMPO = 500_000;

class Reader {
  position = 0;
  constructor(private readonly bytes: Uint8Array) {}

  get done(): boolean {
    return this.position >= this.bytes.length;
  }

  byte(): number {
    const value = this.bytes[this.position];
    if (value === undefined) throw new Error("MIDI file ends early");
    this.position++;
    return value;
  }

  word(): number {
    return (this.byte() << 8) | this.byte();
  }

  long(): number {
    return ((this.word() << 16) | this.word()) >>> 0;
  }

  text(length: number): string {
    return String.fromCharCode(...Array.from({ length }, () => this.byte()));
  }

  /** A variable-length quantity: 7 bits a byte, most significant first. */
  quantity(): number {
    let value = 0;
    for (;;) {
      const b = this.byte();
      value = value * 128 + (b & 0x7f);
      if ((b & 0x80) === 0) return value;
    }
  }

  skip(count: number): void {
    this.position += count;
  }
}

/** Data bytes after each channel message's status byte, by its high nibble. */
const DATA_LENGTH: Readonly<Record<number, number>> = {
  0x80: 2,
  0x90: 2,
  0xa0: 2,
  0xb0: 2,
  0xc0: 1,
  0xd0: 1,
  0xe0: 2,
};

function readTrack(reader: Reader, end: number, tempos: Tempo[]): Track {
  const notes: Note[] = [];
  const sounding = new Map<number, { start: number; velocity: number }[]>();
  let tick = 0;
  let status = 0;
  const release = (key: number, channel: number): void => {
    const held = sounding.get(channel * 128 + key);
    const on = held?.shift();
    if (on) notes.push({ start: on.start, length: tick - on.start, key, velocity: on.velocity });
  };
  while (reader.position < end) {
    tick += reader.quantity();
    let first = reader.byte();
    if (first & 0x80) {
      status = first;
      if (status === 0xff) {
        const type = reader.byte();
        const length = reader.quantity();
        if (type === 0x51 && length === 3) {
          tempos.push({ tick, microseconds: (reader.word() << 8) | reader.byte() });
        } else {
          reader.skip(length);
        }
        continue;
      }
      if (status === 0xf0 || status === 0xf7) {
        reader.skip(reader.quantity());
        continue;
      }
      first = reader.byte();
    }
    const kind = status & 0xf0;
    const channel = status & 0x0f;
    const length = DATA_LENGTH[kind];
    if (length === undefined)
      throw new Error(`MIDI status ${status.toString(16)} without a message`);
    const second = length === 2 ? reader.byte() : 0;
    if (kind === 0x90 && second > 0) {
      const id = channel * 128 + first;
      const held = sounding.get(id) ?? [];
      held.push({ start: tick, velocity: second });
      sounding.set(id, held);
    } else if (kind === 0x80 || kind === 0x90) {
      release(first, channel);
    }
  }
  for (const [id, held] of sounding) {
    for (const on of held) {
      notes.push({
        start: on.start,
        length: tick - on.start,
        key: id % 128,
        velocity: on.velocity,
      });
    }
  }
  notes.sort((a, b) => a.start - b.start || b.key - a.key);
  return { notes, end: tick };
}

export function parseMidi(bytes: Uint8Array): Midi {
  const reader = new Reader(bytes);
  if (reader.text(4) !== "MThd") throw new Error("not a MIDI file");
  const headerLength = reader.long();
  const headerEnd = reader.position + headerLength;
  reader.word();
  const trackCount = reader.word();
  const division = reader.word();
  if (division & 0x8000) throw new Error("SMPTE time divisions are not supported");
  reader.position = headerEnd;
  const tracks: Track[] = [];
  const tempos: Tempo[] = [];
  for (let i = 0; i < trackCount && !reader.done; i++) {
    const id = reader.text(4);
    const length = reader.long();
    const end = reader.position + length;
    if (id === "MTrk") tracks.push(readTrack(reader, end, tempos));
    reader.position = end;
  }
  tempos.sort((a, b) => a.tick - b.tick);
  if (tempos[0]?.tick !== 0) tempos.unshift({ tick: 0, microseconds: DEFAULT_TEMPO });
  return { division, tracks, tempos };
}

/** Seconds from the start to `tick`, by the tempo map. */
export function secondsAt(midi: Midi, tick: number): number {
  let seconds = 0;
  let from = 0;
  let microseconds = DEFAULT_TEMPO;
  for (const tempo of midi.tempos) {
    if (tempo.tick >= tick) break;
    seconds += ((tempo.tick - from) * microseconds) / midi.division / 1e6;
    from = tempo.tick;
    microseconds = tempo.microseconds;
  }
  return seconds + ((tick - from) * microseconds) / midi.division / 1e6;
}
