/**
 * Where a tool window floats: a panel over the page that the user drags by
 * its title bar, kept where it can be seen and dragged back.
 */

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Size {
  readonly width: number;
  readonly height: number;
}

/** How far from the window's edges a tool window is kept, in CSS pixels. */
export const EDGE = 8;

/** How far an arrow key moves a tool window, and with Shift. */
export const STEP = 16;
export const BIG_STEP = 64;

function clamp(value: number, low: number, high: number): number {
  return Math.min(Math.max(value, low), Math.max(low, high));
}

/**
 * Where a window of `size` goes when asked to put its top left corner at
 * `at` in a viewport of `bounds`: inside the viewport, `EDGE` from its
 * sides. A window larger than the viewport keeps its top left corner, and
 * so its title bar, in view.
 */
export function keepInside(at: Point, size: Size, bounds: Size): Point {
  return {
    x: clamp(at.x, EDGE, bounds.width - size.width - EDGE),
    y: clamp(at.y, EDGE, bounds.height - size.height - EDGE),
  };
}

/** Where an arrow key moves a window from `at`, or undefined for any other key. */
export function nudged(at: Point, key: string, shift: boolean): Point | undefined {
  const step = shift ? BIG_STEP : STEP;
  switch (key) {
    case "ArrowLeft":
      return { x: at.x - step, y: at.y };
    case "ArrowRight":
      return { x: at.x + step, y: at.y };
    case "ArrowUp":
      return { x: at.x, y: at.y - step };
    case "ArrowDown":
      return { x: at.x, y: at.y + step };
    default:
      return undefined;
  }
}
