/**
 * Rewind's memory: a moment (the console's state, with what the session
 * needs to know of it) before each of the last frames, newest last. Going
 * back a frame means bringing back the state before the frame shown and
 * running it again, so the frame comes back whole, every bus cycle of it,
 * for the views.
 */
export class StateHistory<T> {
  readonly #capacity: number;
  /** A ring: `#length` moments from `#oldest`, wrapping round. */
  readonly #states: (T | undefined)[];
  #oldest = 0;
  #length = 0;

  /** Keeps at most `capacity` states, forgetting the oldest. */
  constructor(capacity: number) {
    if (!Number.isInteger(capacity) || capacity < 1) {
      throw new RangeError(`a history holds at least one state, not ${String(capacity)}`);
    }
    this.#capacity = capacity;
    this.#states = Array<T | undefined>(capacity).fill(undefined);
  }

  /** The states held. */
  get length(): number {
    return this.#length;
  }

  /** Adds the newest state, forgetting the oldest if the history is full. */
  push(state: T): void {
    this.#states[(this.#oldest + this.#length) % this.#capacity] = state;
    if (this.#length === this.#capacity) {
      this.#oldest = (this.#oldest + 1) % this.#capacity;
    } else {
      this.#length++;
    }
  }

  /**
   * Forgets the newest `count` states, or as many as there are while one is
   * left, and returns the one that becomes the newest. With fewer than two
   * states, changes nothing and returns undefined.
   */
  back(count = 1): T | undefined {
    if (this.#length < 2) {
      return undefined;
    }
    const keep = Math.max(this.#length - count, 1);
    for (let index = keep; index < this.#length; index++) {
      this.#states[this.#slot(index)] = undefined;
    }
    this.#length = keep;
    return this.#states[this.#slot(keep - 1)];
  }

  /** The newest state that `matches`, if any. */
  latest(matches: (state: T) => boolean): T | undefined {
    for (let index = this.#length - 1; index >= 0; index--) {
      const state = this.#states[this.#slot(index)];
      if (state !== undefined && matches(state)) {
        return state;
      }
    }
    return undefined;
  }

  /** Forgets every state. */
  clear(): void {
    this.#states.fill(undefined);
    this.#oldest = 0;
    this.#length = 0;
  }

  #slot(index: number): number {
    return (this.#oldest + index) % this.#capacity;
  }
}
