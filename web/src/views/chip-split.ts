/**
 * How a part opened in the Hardware panel shares its width: its die (or
 * board) on the left, its tables on the right, and a handle between them
 * that moves the line. The die's share of the width is kept as a fraction,
 * so both columns follow the panel as it is resized.
 */

/** The die's least and greatest share of the width, where it starts, and how far a key moves it. */
export const SPLIT = { min: 0.3, max: 0.75, initial: 0.55, step: 0.02 } as const;

/** `share`, kept within the shares the die may have. */
export function clampShare(share: number): number {
  return Math.min(SPLIT.max, Math.max(SPLIT.min, share));
}

/** A share as remembered between visits; anything not written by `shareText` is the initial share. */
export function parseShare(stored: string | null): number {
  const share = stored === null ? Number.NaN : Number(stored);
  return Number.isFinite(share) ? clampShare(share) : SPLIT.initial;
}

/** A share as it is remembered. */
export function shareText(share: number): string {
  return share.toFixed(3);
}

/** The share that puts the line at `x`, in a split that starts at `left` and is `width` wide. */
export function shareAt(x: number, left: number, width: number): number {
  return width <= 0 ? SPLIT.initial : clampShare((x - left) / width);
}

/**
 * The share a key moves the line to, as the ARIA window splitter does: the
 * arrows move it a step, Home and End to either end. Undefined for any
 * other key.
 */
export function shareAfterKey(key: string, share: number): number | undefined {
  switch (key) {
    case "ArrowLeft":
      return clampShare(share - SPLIT.step);
    case "ArrowRight":
      return clampShare(share + SPLIT.step);
    case "Home":
      return SPLIT.min;
    case "End":
      return SPLIT.max;
    default:
      return undefined;
  }
}
