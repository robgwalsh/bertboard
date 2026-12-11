import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from "react";
import {
  FIT,
  VIEW_CHANGED,
  ZOOM_STEP,
  isFit,
  panBy,
  placeOf,
  transformOf,
  wheelFactor,
  zoomAt,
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
 * zoomed in; a drag never opens the part it started on. `view` is the
 * caller's, so it can outlast the drawing. While the view moves the
 * browser slides its last picture of the drawing (`will-change`), soft when
 * zoomed in, and draws it sharp once the view has rested for `SETTLE_MS`.
 */
export function usePanZoom(
  drawingRef: RefObject<SVGSVGElement | null>,
  view: View,
  onView: (view: View) => void,
): PanZoom {
  const [moving, setMoving] = useState(false);
  const [dragging, setDragging] = useState(false);
  // The listeners are added once; they read the latest view and callback here.
  const latestRef = useRef({ view, onView });
  useLayoutEffect(() => {
    latestRef.current = { view, onView };
  });

  useEffect(() => {
    const svg = drawingRef.current;
    if (svg === null) {
      return;
    }
    let settle = 0;
    const change = (next: View) => {
      const { view: now, onView: tell } = latestRef.current;
      if (next.x === now.x && next.y === now.y && next.scale === now.scale) {
        return false;
      }
      // Wheel turns come faster than React draws: the next one builds on this.
      latestRef.current = { view: next, onView: tell };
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
        zoomAt(now, at, wheelFactor(event.deltaY, event.deltaMode, event.ctrlKey)),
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
      change(panBy(press.from, dx / press.width, dy / press.height));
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

/** The zoom buttons beside a drawing: in, out, and back to the whole drawing. */
export function ZoomControls({
  view,
  onView,
}: {
  readonly view: View;
  readonly onView: (view: View) => void;
}) {
  // About the middle of what shows.
  const zoom = (factor: number) => {
    onView(zoomAt(view, { x: 0.5, y: 0.5 }, factor));
  };
  return (
    <div className="zoom-controls" role="group" aria-label="Zoom the drawing">
      <button
        type="button"
        className="zoom-controls__key"
        aria-label="Zoom in"
        title="Zoom in (or turn the wheel)"
        onClick={() => {
          zoom(ZOOM_STEP);
        }}
      >
        +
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
        −
      </button>
      <button
        type="button"
        className="zoom-controls__key zoom-controls__key--fit"
        title="Show the whole drawing"
        disabled={isFit(view)}
        onClick={() => {
          onView(FIT);
        }}
      >
        Fit
      </button>
    </div>
  );
}
