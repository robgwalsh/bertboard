/** How much an underrun's level shrinks each sample: a fade of a few milliseconds. */
const FADE_PER_SAMPLE = 0.99;

/**
 * Audio samples waiting to be played, first in, first out, in a ring buffer
 * of fixed capacity. The audio thread pulls from it as the sound card asks;
 * the emulator pushes a frame's worth at a time.
 *
 * Playback waits until `startAt` samples are queued, so that the bursty
 * arrival of frames does not starve the sound card. If the queue runs dry,
 * the sound fades out (rather than clicking) and playback waits to refill.
 */
export class SampleQueue {
  readonly #buffer: Float32Array<ArrayBuffer>;
  readonly #startAt: number;
  /** Index of the oldest sample. */
  #head = 0;
  #length = 0;
  #playing = false;
  /** The level last played, which an underrun fades out from. */
  #level = 0;

  /**
   * @param capacity most samples to hold; pushing more drops the oldest
   * @param startAt samples to queue before playing, at first and after running dry
   */
  constructor(capacity: number, startAt: number) {
    this.#buffer = new Float32Array(capacity);
    this.#startAt = Math.min(startAt, capacity);
  }

  /** How many samples are queued. */
  get length(): number {
    return this.#length;
  }

  /** Queues `samples` after those already waiting. */
  push(samples: Float32Array): void {
    const capacity = this.#buffer.length;
    const incoming = samples.subarray(Math.max(samples.length - capacity, 0));
    const overflow = Math.max(this.#length + incoming.length - capacity, 0);
    this.#head = (this.#head + overflow) % capacity;
    this.#length -= overflow;
    let tail = (this.#head + this.#length) % capacity;
    for (const sample of incoming) {
      this.#buffer[tail] = sample;
      tail = (tail + 1) % capacity;
    }
    this.#length += incoming.length;
  }

  /** Fills `out` with the oldest queued samples, or with silence while waiting. */
  pull(out: Float32Array): void {
    if (!this.#playing && this.#length >= this.#startAt) {
      this.#playing = true;
    }
    for (let i = 0; i < out.length; i++) {
      if (this.#playing && this.#length > 0) {
        this.#level = this.#buffer[this.#head] ?? 0;
        this.#head = (this.#head + 1) % this.#buffer.length;
        this.#length--;
      } else {
        this.#playing = false;
        this.#level *= FADE_PER_SAMPLE;
      }
      out[i] = this.#level;
    }
  }
}
