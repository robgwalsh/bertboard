/** A rectangle on the page, in CSS pixels, as `getBoundingClientRect` gives it. */
export interface PageRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** The largest radius of the cable's bends, in CSS pixels. */
export const BEND = 24;

/** `value` to a tenth of a pixel, so the same layout always gives the same path. */
function tenth(value: number): string {
  return String(Math.round(value * 10) / 10);
}

/**
 * The video cable's path across the page, in the coordinates of `origin`
 * (the drawing it goes in): from the right end of `lead`, the board's own
 * horizontal stretch of cable, to the middle of `frame`'s left edge (the
 * picture's frame). It runs along, crosses at the middle of the gap, and
 * runs along again, its corners rounded. Undefined when there is nothing to
 * draw: the board hidden (an empty `lead`), or the frame not to its right.
 * A board zoomed in shows only what its place, `clip`, shows of it, so the
 * cable leaves from the nearest point of the place's edge.
 */
export function cableRoute(
  lead: PageRect,
  frame: PageRect,
  origin: PageRect,
  clip: PageRect = lead,
): string | undefined {
  if (lead.width === 0 || frame.width === 0) {
    return undefined;
  }
  const leadY = lead.top + lead.height / 2;
  const fromX = Math.min(lead.left + lead.width, clip.left + clip.width) - origin.left;
  const fromY = Math.min(Math.max(leadY, clip.top), clip.top + clip.height) - origin.top;
  const toX = frame.left - origin.left;
  const toY = frame.top + frame.height / 2 - origin.top;
  const gap = toX - fromX;
  if (gap <= 0) {
    return undefined;
  }
  const middle = fromX + gap / 2;
  const drop = toY - fromY;
  const radius = Math.min(BEND, gap / 2, Math.abs(drop) / 2);
  if (radius < 0.5) {
    return `M${tenth(fromX)} ${tenth(fromY)}H${tenth(toX)}`;
  }
  const down = Math.sign(drop);
  return [
    `M${tenth(fromX)} ${tenth(fromY)}`,
    `H${tenth(middle - radius)}`,
    `Q${tenth(middle)} ${tenth(fromY)} ${tenth(middle)} ${tenth(fromY + down * radius)}`,
    `V${tenth(toY - down * radius)}`,
    `Q${tenth(middle)} ${tenth(toY)} ${tenth(middle + radius)} ${tenth(toY)}`,
    `H${tenth(toX)}`,
  ].join("");
}
