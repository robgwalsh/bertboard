/**
 * The speeds the console runs at, as frames run (or, below zero, gone back)
 * for each frame the console's own clock is due: rewind ×4 to fast forward
 * ×4, with no stop between them, as pausing has its own control.
 */
export const SPEEDS = [-4, -2, -1, 1, 2, 4] as const;

export type Speed = (typeof SPEEDS)[number];

/** The speed one step slower than `speed`, staying at the slowest. */
export function slower(speed: Speed): Speed {
  return SPEEDS[Math.max(SPEEDS.indexOf(speed) - 1, 0)] ?? speed;
}

/** The speed one step faster than `speed`, staying at the fastest. */
export function faster(speed: Speed): Speed {
  return SPEEDS[Math.min(SPEEDS.indexOf(speed) + 1, SPEEDS.length - 1)] ?? speed;
}

/** The speed as printed in the console's speed window: `−2×`, `1×`, `4×`. */
export function speedLabel(speed: Speed): string {
  return `${speed < 0 ? "−" : ""}${String(Math.abs(speed))}×`;
}

/** The speed in words, for its accessible name. */
export function speedWords(speed: Speed): string {
  if (speed === 1) {
    return "normal speed";
  }
  return `${speed < 0 ? "rewinding" : "fast forward"} at ${String(Math.abs(speed))} times`;
}
