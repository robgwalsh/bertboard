/**
 * Zooming and panning a drawing: how far in it is, and which part of it
 * shows. The drawing is moved by a CSS transform, so the browser can slide
 * its last picture of it while the view changes, and draw it sharp again
 * once the view rests.
 */

/**
 * How a drawing is viewed: scaled by `scale` about its top left corner,
 * then moved by `x` and `y`, as fractions of its own width and height.
 */
export interface View {
  readonly x: number;
  readonly y: number;
  readonly scale: number;
}

/** The view's zoom as a percentage of the whole drawing fitted to its place, such as "150%". */
export function zoomPercent(view: View): string {
  return `${String(Math.round(view.scale * 100))}%`;
}

/** A point, as fractions of the drawing's width and height. */
export interface Fraction {
  readonly x: number;
  readonly y: number;
}

/** A rectangle on the page, in CSS pixels, as `getBoundingClientRect` gives it. */
export interface Rect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** The whole drawing, fitted to its place. */
export const FIT: View = { x: 0, y: 0, scale: 1 };

/** The furthest in a drawing can be zoomed, unless it has more to show. */
export const MAX_SCALE = 2.5;

/** How much a zoom button zooms. */
export const ZOOM_STEP = 1.5;

/** The event a drawing sends, bubbling, when its view has changed, for what follows it on the page. */
export const VIEW_CHANGED = "viewchange";

function clamp(value: number, low: number, high: number): number {
  return Math.min(Math.max(value, low), high);
}

/** `view` kept in bounds: no further out than fitted, no further in than `furthest`, and never showing past the drawing's edges. */
export function bounded(view: View, furthest = MAX_SCALE): View {
  const scale = clamp(view.scale, 1, furthest);
  return { x: clamp(view.x, 1 - scale, 0), y: clamp(view.y, 1 - scale, 0), scale };
}

/** Whether `view` shows the whole drawing. */
export function isFit(view: View): boolean {
  return view.scale === 1;
}

/** The CSS transform that shows the drawing as `view` says, about its top left corner. */
export function transformOf(view: View): string {
  return `translate(${String(view.x * 100)}%, ${String(view.y * 100)}%) scale(${String(view.scale)})`;
}

/**
 * Where a point on the page falls in the drawing's place, as fractions of
 * it: `shown` is the drawing's rectangle as it is drawn now, under `view`.
 */
export function placeOf(view: View, shown: Rect, clientX: number, clientY: number): Fraction {
  return {
    x: ((clientX - shown.left) / shown.width) * view.scale + view.x,
    y: ((clientY - shown.top) / shown.height) * view.scale + view.y,
  };
}

/** `view` zoomed by `factor` about `at`, which stays where it is on the page. */
export function zoomAt(view: View, at: Fraction, factor: number, furthest = MAX_SCALE): View {
  const scale = clamp(view.scale * factor, 1, furthest);
  const ratio = scale / view.scale;
  return bounded(
    { x: at.x - (at.x - view.x) * ratio, y: at.y - (at.y - view.y) * ratio, scale },
    furthest,
  );
}

/** `view` moved by `dx` and `dy`, as fractions of the drawing's place. */
export function panBy(view: View, dx: number, dy: number, furthest = MAX_SCALE): View {
  return bounded({ ...view, x: view.x + dx, y: view.y + dy }, furthest);
}

/** A width and a height. */
export interface Size {
  readonly width: number;
  readonly height: number;
}

/** How many CSS pixels a drawing's unit takes when the whole of it is fitted to `place`. */
export function fittedScale(place: Size, drawing: Size): number {
  return Math.min(place.width / drawing.width, place.height / drawing.height);
}

/** The view of a drawing, fitted to and centred in `place`, that fills the place with the part of it in `region`. */
export function viewOnto(
  place: Size,
  drawing: Size,
  region: Size & { readonly x: number; readonly y: number },
  furthest = MAX_SCALE,
): View {
  const unit = fittedScale(place, drawing);
  const scale = fittedScale(place, region) / unit;
  // Where the region's middle is along one side of the place, as a fraction of it, unzoomed.
  const along = (room: number, length: number, middle: number) =>
    0.5 + ((middle - length / 2) * unit) / room;
  const x = along(place.width, drawing.width, region.x + region.width / 2);
  const y = along(place.height, drawing.height, region.y + region.height / 2);
  return bounded({ x: 0.5 - x * scale, y: 0.5 - y * scale, scale }, furthest);
}

/** How near its place's edge, as a fraction of the place, what is brought into view may be. */
const VIEW_MARGIN = 0.12;

/** `view` moved no further than it must be to show the part of the drawing from `from` to `to`. */
export function bringInto(view: View, from: Fraction, to: Fraction): View {
  const shift = (along: "x" | "y") => {
    const low = from[along] * view.scale + view[along];
    const high = to[along] * view.scale + view[along];
    if (low >= 0 && high <= 1) {
      return 0;
    }
    // Its start, if it is too long to show whole.
    return Math.max(Math.min(0, 1 - VIEW_MARGIN - high), VIEW_MARGIN - low);
  };
  return bounded({ ...view, x: view.x + shift("x"), y: view.y + shift("y") });
}

/**
 * How much a wheel turn zooms: `deltaY` in the units `deltaMode` names
 * (pixels, lines or pages), in by turning it away. A pinch on a touchpad
 * comes as a wheel turn with `pinch` set, in small steps, so it counts more.
 */
export function wheelFactor(deltaY: number, deltaMode: number, pinch: boolean): number {
  const pixels = deltaMode === 1 ? deltaY * 16 : deltaMode === 2 ? deltaY * 400 : deltaY;
  return Math.exp(-pixels * (pinch ? 0.01 : 0.0015));
}
