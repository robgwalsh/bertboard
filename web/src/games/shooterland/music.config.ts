/**
 * How each of Shooterland's songs is arranged for the APU: which MIDI tracks
 * each channel plays, shifted by how many semitones, with which instrument.
 * All of the music's tuning is here; games/shooterland/music.s is generated
 * from it by music.ts.
 *
 * A channel takes its notes from its tracks in order: while the first has a
 * note sounding the channel plays it, otherwise the second's, and so on.
 * Within a track playing chords, `voice` picks the chord's top or bottom
 * note. The noise channel plays a pitched track as drums: higher notes give
 * shorter noise periods, which sound higher.
 */

export type Channel = "pulse1" | "pulse2" | "triangle" | "noise";

export interface Part {
  /** MIDI track numbers (0 is the tempo track), in priority order. */
  readonly tracks: readonly number[];
  readonly instrument: InstrumentName;
  /** Semitones to shift by. */
  readonly transpose?: number;
  readonly voice?: "top" | "bottom";
}

export interface Song {
  /** The label in music.s. */
  readonly name: string;
  /** The file in the shooterland package's assets/music/. */
  readonly file: string;
  readonly parts: Readonly<Partial<Record<Channel, Part>>>;
}

/**
 * An instrument: the pulse's duty (0-3: 12.5%, 25%, 50%, 75%) and a volume
 * per frame from the note's start (0-15), the last held for the rest of the
 * note. The triangle has no volume: it sounds while the volume is above 0.
 */
export interface Instrument {
  readonly duty: number;
  readonly volumes: readonly number[];
}

export const INSTRUMENTS = {
  /** A plucked or struck note that dies away. */
  pluck: { duty: 1, volumes: [12, 11, 10, 9, 8, 7, 7, 6, 6, 5, 5, 5, 4, 4, 4, 3] },
  /** A held lead. */
  lead: { duty: 2, volumes: [9, 11, 11, 10, 10, 9, 9, 8] },
  /** A soft accompaniment, under the lead. */
  pad: { duty: 1, volumes: [3, 4, 5, 6, 6, 5] },
  /** A plucked accompaniment, under the lead. */
  soft: { duty: 2, volumes: [8, 7, 6, 5, 5, 4, 4, 3, 3, 2] },
  /** The triangle's bass. */
  bass: { duty: 0, volumes: [15] },
  /** A short drum hit. */
  drum: { duty: 0, volumes: [11, 8, 5, 3, 2, 1, 0] },
} as const satisfies Readonly<Record<string, Instrument>>;

export type InstrumentName = keyof typeof INSTRUMENTS;

/** The title's theme also plays on the map (the original's two files are the same song). */
export const SONGS: readonly Song[] = [
  {
    name: "title",
    file: "titlescreen.mid",
    parts: {
      pulse1: { tracks: [2], instrument: "pluck", transpose: 12 },
      pulse2: { tracks: [3, 1], instrument: "soft", transpose: 12, voice: "top" },
      triangle: { tracks: [4], instrument: "bass", transpose: 12 },
      noise: { tracks: [1], instrument: "drum", voice: "bottom" },
    },
  },
  {
    name: "world1",
    file: "world1.mid",
    parts: {
      pulse1: { tracks: [1], instrument: "lead", voice: "top" },
      pulse2: { tracks: [3, 5, 4], instrument: "pad", voice: "top" },
      triangle: { tracks: [6], instrument: "bass", transpose: 12 },
      noise: { tracks: [2], instrument: "drum", voice: "bottom" },
    },
  },
  {
    name: "world2",
    file: "world2.mid",
    parts: {
      pulse1: { tracks: [1], instrument: "pluck", voice: "top" },
      pulse2: { tracks: [4, 2, 5], instrument: "soft", voice: "top" },
      triangle: { tracks: [6], instrument: "bass", transpose: 12, voice: "bottom" },
    },
  },
  {
    name: "world3",
    file: "world3.mid",
    parts: {
      pulse1: { tracks: [1, 5], instrument: "lead", voice: "top" },
      pulse2: { tracks: [2, 3], instrument: "pad", voice: "top" },
      triangle: { tracks: [7], instrument: "bass", transpose: 12, voice: "bottom" },
    },
  },
  {
    name: "world4",
    file: "world4.mid",
    parts: {
      pulse1: { tracks: [2, 1, 3], instrument: "pluck", voice: "top" },
      pulse2: { tracks: [5], instrument: "pad", voice: "top" },
      triangle: { tracks: [6], instrument: "bass", transpose: 12 },
      noise: { tracks: [4], instrument: "drum", voice: "top" },
    },
  },
  {
    name: "world5",
    file: "world5.mid",
    parts: {
      pulse1: { tracks: [1], instrument: "pluck" },
      pulse2: { tracks: [2], instrument: "pad", voice: "top" },
      triangle: { tracks: [4], instrument: "bass", transpose: 12 },
      noise: { tracks: [3], instrument: "drum", voice: "bottom" },
    },
  },
  {
    name: "world6",
    file: "world6.mid",
    parts: {
      pulse1: { tracks: [2], instrument: "lead", voice: "top" },
      pulse2: { tracks: [1, 3], instrument: "pad", voice: "top" },
      triangle: { tracks: [5], instrument: "bass", transpose: 12 },
      noise: { tracks: [4], instrument: "drum", voice: "bottom" },
    },
  },
];
