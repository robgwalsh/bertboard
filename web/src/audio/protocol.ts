/**
 * What the page and the audio thread's sample player tell each other.
 *
 * - The page posts each batch of samples as a `Float32Array`, transferring
 *   its buffer.
 * - The player posts how many samples it has queued, as a number, every few
 *   blocks it plays.
 */

/** The name the sample player registers under. */
export const SAMPLE_PLAYER = "sample-player";

/** The options the sample player is created with (`processorOptions`). */
export interface SamplePlayerOptions {
  /** Seconds of sound to queue before playing. */
  readonly startSeconds: number;
  /** Most seconds of sound to queue; more drops the oldest. */
  readonly capacitySeconds: number;
}
