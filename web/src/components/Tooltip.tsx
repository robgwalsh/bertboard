import { useLayoutEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { drawerWidth, placeDrawer, type Box } from "../views/tooltip-place";

interface TooltipProps {
  readonly id: string;
  /** What the tooltip describes, in viewport pixels. */
  readonly anchor: Box;
  /** What the drawer is centred across, in viewport pixels: the panel the part is drawn in. */
  readonly frame: Box;
  /** The colour of the part it explains, which edges the drawer and fills its tab. */
  readonly tone: string | undefined;
  readonly children: ReactNode;
}

/**
 * A tooltip as a drawer pulled out of the window's bottom edge, or its top
 * when the bottom would cover `anchor`, centred across `frame`, edged in
 * the part's colour, with a tab facing the drawing. It is drawn over the
 * whole page, so no panel's edge clips it, and it lets the pointer through
 * to what lies under it.
 */
export function Tooltip({ id, anchor, frame, tone, children }: TooltipProps) {
  const ref = useRef<HTMLDivElement>(null);

  // Its size is known only once it is laid out, so it is placed then, hidden
  // until it is.
  useLayoutEffect(() => {
    const tooltip = ref.current;
    if (tooltip === null) {
      return;
    }
    const size = { width: tooltip.offsetWidth, height: tooltip.offsetHeight };
    const viewport = { width: document.documentElement.clientWidth, height: window.innerHeight };
    const place = placeDrawer(frame, anchor, size, viewport);
    tooltip.style.left = `${String(place.left)}px`;
    tooltip.style.top = `${String(place.top)}px`;
    tooltip.setAttribute("data-edge", place.edge);
    if (tone === undefined) {
      tooltip.style.removeProperty("--part-tone");
    } else {
      tooltip.style.setProperty("--part-tone", tone);
    }
    tooltip.style.visibility = "visible";
  }, [anchor, frame, tone]);

  return createPortal(
    <div ref={ref} id={id} role="tooltip" className="tooltip" style={{ width: drawerWidth(frame) }}>
      {children}
    </div>,
    document.body,
  );
}
