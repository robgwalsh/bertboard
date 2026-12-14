import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { drawerRoom, placeDrawer, type Box } from "../views/tooltip-place";

interface TooltipProps {
  readonly id: string;
  /** What the tooltip describes, in viewport pixels. */
  readonly anchor: Box;
  /** What the drawer is centred across, in viewport pixels: the panel the part is drawn in. */
  readonly frame: Box;
  /** The colour of the part it explains, which edges the drawer and fills its tab. */
  readonly tone: string | undefined;
  /** Set when the drawer was asked to stay: its name, and what its cross does. */
  readonly held?: { readonly name: string; readonly onClose: () => void } | undefined;
  readonly children: ReactNode;
}

/**
 * A tooltip as a drawer pulled out of the window's bottom edge, or its top
 * when the bottom would cover `anchor`, centred across `frame`, edged in
 * the part's colour, with a tab facing the drawing. It is drawn over the
 * whole page, so no panel's edge clips it, and it lets the pointer through
 * to what lies under it, unless it is `held` open: then it is a panel of its
 * own, to point at, scroll and close.
 */
export function Tooltip({ id, anchor, frame, tone, held, children }: TooltipProps) {
  const ref = useRef<HTMLDivElement>(null);

  // Its size is known only once it is laid out, so it is placed then, hidden
  // until it is, and again whenever it is drawn, as what it holds may have grown.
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
  });

  return createPortal(
    <div
      ref={ref}
      id={id}
      role={held === undefined ? "tooltip" : "dialog"}
      aria-label={held?.name}
      className={held === undefined ? "tooltip" : "tooltip tooltip--held"}
      style={{ "--room": `${String(drawerRoom(frame))}px` } as CSSProperties}
    >
      {children}
      {held !== undefined && (
        <button type="button" className="tooltip__close" aria-label="Close" onClick={held.onClose}>
          ×
        </button>
      )}
    </div>,
    document.body,
  );
}
