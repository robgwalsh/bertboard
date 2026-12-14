/**
 * What the Board Paint tool can take back: each stroke, line or fill as the
 * pixels it changed, with what they were.
 */

import type { Picture, Rect } from "./picture";

/** One stroke, line or fill in one colour, as it is painted: the pixels it changed and what each was. */
export class Change {
  /** The palette index it paints. */
  readonly colour: number;
  #offsets = new Uint32Array(256);
  #olds = new Uint8Array(256);
  #length = 0;

  constructor(colour: number) {
    this.colour = colour;
  }

  /** Notes that the pixel at `offset`, which was `old`, is about to be painted. */
  record(offset: number, old: number): void {
    if (this.#length === this.#offsets.length) {
      const offsets = new Uint32Array(this.#length * 2);
      offsets.set(this.#offsets);
      this.#offsets = offsets;
      const olds = new Uint8Array(this.#length * 2);
      olds.set(this.#olds);
      this.#olds = olds;
    }
    this.#offsets[this.#length] = offset;
    this.#olds[this.#length] = old;
    this.#length += 1;
  }

  /** How many pixels it changed. */
  get length(): number {
    return this.#length;
  }

  /** The memory it holds, in bytes. */
  get bytes(): number {
    return this.#length * 5;
  }

  /** Puts every pixel back as it was. */
  revert(picture: Picture): void {
    for (let each = 0; each < this.#length; each += 1) {
      picture.pixels[this.#offsets[each] ?? 0] = this.#olds[each] ?? 0;
    }
  }

  /** Paints every pixel again. */
  apply(picture: Picture): void {
    for (let each = 0; each < this.#length; each += 1) {
      picture.pixels[this.#offsets[each] ?? 0] = this.colour;
    }
  }
}

interface Step {
  readonly id: number;
  readonly change: Change;
  /** The part of the picture the change is in. */
  readonly rect: Rect;
}

/** The most the steps kept may hold, in bytes, before the oldest are forgotten. */
export const HISTORY_BYTES = 256 * 1024 * 1024;

/** The steps taken on a picture, to undo and redo. */
export class History {
  readonly #limit: number;
  #done: Step[] = [];
  #undone: Step[] = [];
  #next = 1;

  constructor(limit = HISTORY_BYTES) {
    this.#limit = limit;
  }

  /** Keeps a change already painted, in `rect`, as the newest step; one that changed nothing is not a step. */
  push(change: Change, rect: Rect | undefined): void {
    if (change.length === 0 || rect === undefined) {
      return;
    }
    this.#done.push({ id: this.#next, change, rect });
    this.#next += 1;
    this.#undone = [];
    let bytes = this.#done.reduce((sum, step) => sum + step.change.bytes, 0);
    while (bytes > this.#limit && this.#done.length > 1) {
      bytes -= this.#done.shift()?.change.bytes ?? 0;
    }
  }

  get canUndo(): boolean {
    return this.#done.length > 0;
  }

  get canRedo(): boolean {
    return this.#undone.length > 0;
  }

  /** Which step the picture is at: 0 as it was opened. A picture saved at one step has unsaved paint at any other. */
  get at(): number {
    return this.#done.at(-1)?.id ?? 0;
  }

  /** Takes the newest step back, and says which part of the picture changed. */
  undo(picture: Picture): Rect | undefined {
    const step = this.#done.pop();
    if (step === undefined) {
      return undefined;
    }
    step.change.revert(picture);
    this.#undone.push(step);
    return step.rect;
  }

  /** Paints the step last taken back again, and says which part of the picture changed. */
  redo(picture: Picture): Rect | undefined {
    const step = this.#undone.pop();
    if (step === undefined) {
      return undefined;
    }
    step.change.apply(picture);
    this.#done.push(step);
    return step.rect;
  }
}
