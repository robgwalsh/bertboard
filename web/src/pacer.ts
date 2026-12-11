/** The NTSC NES's CPU clock: the 21.477272 MHz master clock divided by 12. */
const CPU_HZ = 21_477_272 / 12;
/** CPU cycles per frame: 341 × 262 dots, one fewer every other frame, at 3 dots a cycle. */
const CYCLES_PER_FRAME = (341 * 262 - 0.5) / 3;

/** Frames per second of an NTSC NES: about 60.0988. */
export const NTSC_FRAME_RATE = CPU_HZ / CYCLES_PER_FRAME;

/**
 * Decides how many frames to emulate on each display refresh, so the console
 * runs at its own rate whatever the display's.
 */
export class FramePacer {
  readonly #frameMs: number;
  readonly #maxFrames: number;
  #last: number | undefined;
  #owed = 0;

  /**
   * @param rate frames per second to run at
   * @param maxFrames most frames to run on one refresh: after a stall (a
   *   background tab, a breakpoint) the console resumes instead of racing
   *   to catch up
   */
  constructor(rate = NTSC_FRAME_RATE, maxFrames = 3) {
    this.#frameMs = 1000 / rate;
    this.#maxFrames = maxFrames;
  }

  /** How many frames are due at time `now`, in milliseconds. */
  framesDue(now: number): number {
    if (this.#last === undefined) {
      this.#last = now;
      return 1;
    }
    this.#owed += now - this.#last;
    this.#last = now;
    const frames = Math.floor(this.#owed / this.#frameMs);
    this.#owed -= frames * this.#frameMs;
    if (frames > this.#maxFrames) {
      this.#owed = 0;
      return this.#maxFrames;
    }
    return frames;
  }

  /** Forgets the time so far, for when running resumes after a pause. */
  reset(): void {
    this.#last = undefined;
    this.#owed = 0;
  }
}
