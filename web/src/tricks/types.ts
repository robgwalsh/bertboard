/**
 * The shape of the Board Library's Tricks shelf: a case study of the tricks
 * one game here uses, and the tricks commercial games are known for.
 */

import type { Reference } from "../boards/types";

/** A game a trick is known from. */
export interface TrickGame {
  readonly title: string;
  /** Who made or published it and when, where a source says. */
  readonly credit?: string;
}

/** A trick a commercial game used to get past one of the console's limits. */
export interface Trick {
  /** Stable id, e.g. "sprite-zero-split". */
  readonly id: string;
  readonly title: string;
  /** The limit it gets past, in a sentence. */
  readonly limit: string;
  readonly games: readonly TrickGame[];
  /** How it works, a paragraph each. */
  readonly how: readonly string[];
  /** Every page the facts above come from. */
  readonly references: readonly Reference[];
}

/** A run of the picture's 240 lines, in a case study's map of a frame. */
export interface FrameBand {
  /** The first line and the line after the last. */
  readonly from: number;
  readonly to: number;
  readonly label: string;
  readonly note: string;
  readonly tone: "sky" | "bar" | "grid";
}

/** A table of measurements. */
export interface StudyTable {
  readonly caption: string;
  readonly columns: readonly string[];
  readonly rows: readonly (readonly string[])[];
}

export interface StudySection {
  readonly id: string;
  readonly title: string;
  readonly paragraphs: readonly string[];
  readonly table?: StudyTable;
}

/** A long look at how one game in `games/` gets past the console's limits. */
export interface CaseStudy {
  readonly id: string;
  readonly title: string;
  /** One sentence for its card, at most 140 characters. */
  readonly summary: string;
  /** The game's folder in `games/`. */
  readonly game: string;
  readonly frame: readonly FrameBand[];
  readonly sections: readonly StudySection[];
  readonly references: readonly Reference[];
}
