/** Seconds of sound the player aims to keep queued: enough to ride out uneven frames. */
export const TARGET_LATENCY_SECONDS = 0.05;

/**
 * The largest change in the emulator's sample rate: 0.5%, under a tenth of a
 * semitone, too little to hear.
 */
const MAX_ADJUSTMENT = 0.005;

/**
 * How much faster than nominal the emulator should make samples, given how
 * much sound is queued.
 *
 * The display paces the emulator, and the sound card plays on its own
 * clock, so the two drift apart. Making slightly more samples when the queue
 * runs low, and fewer when it fills, keeps it near the target without
 * dropping or repeating any.
 */
export function rateScale(queuedSeconds: number, target = TARGET_LATENCY_SECONDS): number {
  const shortfall = (target - queuedSeconds) / target;
  return 1 + Math.min(Math.max(shortfall * MAX_ADJUSTMENT, -MAX_ADJUSTMENT), MAX_ADJUSTMENT);
}
