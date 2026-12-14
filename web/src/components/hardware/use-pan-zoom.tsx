import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from "react";
import {
  FIT,
  MAX_SCALE,
  VIEW_CHANGED,
  ZOOM_STEP,
  isFit,
  panBy,
  placeOf,
  transformOf,
  wheelFactor,
  zoomAt,
  zoomPercent,
  type View,
} from "../../views/pan-zoom";

/** How far the pointer moves, in CSS pixels, before a press becomes a drag and not a click. */
const DRAG_SLOP = 4;

/** The page's class while a drawing is dragged. */
const PANNING = "panning";

/** How long a view rests, in milliseconds, before the drawing is drawn sharp at its new size. */
const SETTLE_MS = 150;

export interface PanZoom {
  /** The drawing's style and classes for `view`. */
  readonly style: CSSProperties;
  readonly className: string;
}

/**
 * Zooming and panning the SVG `drawingRef` holds, whose parent clips it: the wheel
 * (or a touchpad's pinch) zooms about the pointer, and a drag pans while
 * zoomed in, no further in than `furthest`; a drag never opens the part it started on. `view` is the
 * caller's, so it can outlast the drawing. While the view moves the
 * browser slides its last picture of the drawing (`will-change`), soft when
 * zoomed in, and draws it sharp once the view has rested for `SETTLE_MS`.
 */
export function usePanZoom(
  drawingRef: RefObject<SVGSVGElement | null>,
  view: View,
  onView: (view: View) => void,
  furthest = MAX_SCALE,
): PanZoom {
  const [moving, setMoving] = useState(false);
  const [dragging, setDragging] = useState(false);
  // The listeners are added once; they read the latest view and callback here.
  const latestRef = useRef({ view, onView, furthest });
  useLayoutEffect(() => {
    latestRef.current = { view, onView, furthest };
  });

  useEffect(() => {
    const svg = drawingRef.current;
    if (svg === null) {
      return;
    }
    let settle = 0;
    const change = (next: View) => {
      const { view: now, onView: tell, furthest: limit } = latestRef.current;
      if (next.x === now.x && next.y === now.y && next.scale === now.scale) {
        return false;
      }
      // Wheel turns come faster than React draws: the next one builds on this.
      latestRef.current = { view: next, onView: tell, furthest: limit };
      setMoving(true);
      clearTimeout(settle);
      settle = window.setTimeout(() => {
        setMoving(false);
      }, SETTLE_MS);
      tell(next);
      return true;
    };

    const onWheel = (event: WheelEvent) => {
      const { view: now } = latestRef.current;
      const at = placeOf(now, svg.getBoundingClientRect(), event.clientX, event.clientY);
      const zoomed = change(
        zoomAt(
          now,
          at,
          wheelFactor(event.deltaY, event.deltaMode, event.ctrlKey),
          latestRef.current.furthest,
        ),
      );
      // A turn that changes nothing (out, when fitted) scrolls the page as usual;
      // a pinch never zooms the page.
      if (zoomed || event.ctrlKey) {
        event.preventDefault();
      }
    };

    let press:
      { id: number; x: number; y: number; from: View; width: number; height: number } | undefined;
    let dragged = false;
    const onDown = (event: PointerEvent) => {
      const { view: now } = latestRef.current;
      dragged = false;
      if (event.button !== 0 || isFit(now)) {
        return;
      }
      const shown = svg.getBoundingClientRect();
      press = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        from: now,
        // The drawing's place, unzoomed: what the view's fractions are of.
        width: shown.width / now.scale,
        height: shown.height / now.scale,
      };
    };
    const onMove = (event: PointerEvent) => {
      if (press?.id !== event.pointerId) {
        return;
      }
      const dx = event.clientX - press.x;
      const dy = event.clientY - press.y;
      if (!dragged && Math.hypot(dx, dy) < DRAG_SLOP) {
        return;
      }
      if (!dragged) {
        dragged = true;
        svg.setPointerCapture(event.pointerId);
        // A drag pans; it does not select the words it passes over, here or beside.
        document.documentElement.classList.add(PANNING);
        window.getSelection()?.removeAllRanges();
        setDragging(true);
      }
      change(panBy(press.from, dx / press.width, dy / press.height, latestRef.current.furthest));
    };
    const onUp = () => {
      press = undefined;
      document.documentElement.classList.remove(PANNING);
      setDragging(false);
    };
    // The click that ends a drag is not a click on the part it started on.
    const onClick = (event: MouseEvent) => {
      if (dragged) {
        dragged = false;
        event.stopPropagation();
        event.preventDefault();
      }
    };

    svg.addEventListener("wheel", onWheel, { passive: false });
    svg.addEventListener("pointerdown", onDown);
    svg.addEventListener("pointermove", onMove);
    svg.addEventListener("pointerup", onUp);
    svg.addEventListener("pointercancel", onUp);
    svg.addEventListener("click", onClick, true);
    return () => {
      clearTimeout(settle);
      document.documentElement.classList.remove(PANNING);
      svg.removeEventListener("wheel", onWheel);
      svg.removeEventListener("pointerdown", onDown);
      svg.removeEventListener("pointermove", onMove);
      svg.removeEventListener("pointerup", onUp);
      svg.removeEventListener("pointercancel", onUp);
      svg.removeEventListener("click", onClick, true);
    };
  }, [drawingRef]);

  // What follows the drawing on the page (the video cable) hears that it moved.
  useEffect(() => {
    drawingRef.current?.dispatchEvent(new Event(VIEW_CHANGED, { bubbles: true }));
  }, [drawingRef, view]);

  const classes = ["pan-zoom"];
  if (!isFit(view)) {
    classes.push("pan-zoom--zoomed");
  }
  if (moving) {
    classes.push("pan-zoom--moving");
  }
  if (dragging) {
    classes.push("pan-zoom--dragging");
  }
  return { style: { transform: transformOf(view) }, className: classes.join(" ") };
}

/** The zoom keys' icons: 24-unit stroke drawings, as the front panel's are. */
function ZoomIcon({ d }: { readonly d: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.25"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={d} />
    </svg>
  );
}

const PLUS = "M12 5v14M5 12h14";
const MINUS = "M5 12h14";
/** Four corners, pointing out: the whole drawing. */
const CORNERS = "M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5";
/** A chip: a square with its pins, for going close up on its die. */
const CHIP = "M8 8h8v8H8zM10 8V4M14 8V4M10 20v-4M14 20v-4M8 10H4M8 14H4M20 10h-4M20 14h-4";
/** A controller: its body, its cross and, as dots, its two buttons. */
export const PAD_ICON =
  "M5 7h14a3 3 0 0 1 3 3v4a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3v-4a3 3 0 0 1 3-3zM7 10.5v3M5.5 12h3M15 13h.01M18 11h.01";

/** A path with a stop at each end, for the signal tour's switch. */
export const TOUR_ICON =
  "M5 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM19 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM7 17h5V7h5";

/** A switch beside the zoom keys, in a strip of its own, lit while on. */
export function ZoomSwitch({
  on,
  onToggle,
  label,
  icon,
}: {
  readonly on: boolean;
  readonly onToggle: () => void;
  /** What it shows, as its accessible name and title say. */
  readonly label: string;
  /** Its icon's path, in 24 units. */
  readonly icon: string;
}) {
  return (
    <div className="zoom-controls__strip">
      <button
        type="button"
        className="zoom-controls__key"
        aria-pressed={on}
        aria-label={label}
        title={on ? `Hide the ${label.toLowerCase()}` : `Show the ${label.toLowerCase()}`}
        onClick={onToggle}
      >
        <ZoomIcon d={icon} />
      </button>
    </div>
  );
}

/**
 * The zoom keys in a drawing's corner: in, out, and back to the whole
 * drawing, after any `switches` (`ZoomSwitch`es) the drawing has.
 */
export function ZoomControls({
  view,
  onView,
  switches,
  furthest = MAX_SCALE,
  closeUp,
}: {
  readonly view: View;
  readonly onView: (view: View) => void;
  readonly switches?: ReactNode;
  /** The furthest in the drawing can be zoomed. */
  readonly furthest?: number;
  /** What a key of its own goes close up on, in a drawing that is mostly something else. */
  readonly closeUp?: {
    readonly name: string;
    readonly shown: boolean;
    readonly show: () => void;
  };
}) {
  // About the middle of what shows.
  const zoom = (factor: number) => {
    onView(zoomAt(view, { x: 0.5, y: 0.5 }, factor, furthest));
  };
  return (
    <div className="zoom-controls">
      {switches}
      <div className="zoom-controls__strip">
        <output className="zoom-controls__level" aria-label="Zoom level" title="Zoom level">
          {zoomPercent(view)}
        </output>
      </div>
      <div className="zoom-controls__strip" role="group" aria-label="Zoom the drawing">
        <button
          type="button"
          className="zoom-controls__key"
          aria-label="Zoom in"
          title="Zoom in (or turn the wheel)"
          onClick={() => {
            zoom(ZOOM_STEP);
          }}
        >
          <ZoomIcon d={PLUS} />
        </button>
        <button
          type="button"
          className="zoom-controls__key"
          aria-label="Zoom out"
          title="Zoom out"
          disabled={isFit(view)}
          onClick={() => {
            zoom(1 / ZOOM_STEP);
          }}
        >
          <ZoomIcon d={MINUS} />
        </button>
        <button
          type="button"
          className="zoom-controls__key"
          aria-label="Fit the whole drawing"
          title="Fit the whole drawing"
          disabled={isFit(view)}
          onClick={() => {
            onView(FIT);
          }}
        >
          <ZoomIcon d={CORNERS} />
        </button>
        {closeUp !== undefined && (
          <button
            type="button"
            className="zoom-controls__key"
            aria-label={`Close up on ${closeUp.name}`}
            title={`Close up on ${closeUp.name}`}
            disabled={closeUp.shown}
            onClick={closeUp.show}
          >
            <ZoomIcon d={CHIP} />
          </button>
        )}
      </div>
    </div>
  );
}
