import { useLayoutEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { dockTooltip, dockedWidth, placeTooltip, type Box } from "../views/tooltip-place";

interface TooltipProps {
  readonly id: string;
  /** What the tooltip describes, in viewport pixels. */
  readonly anchor: Box;
  /**
   * A frame to dock in, in viewport pixels: the tooltip goes across its foot,
   * wide and short, or across its head when the foot would cover `anchor`.
   */
  readonly dock?: Box | undefined;
  readonly children: ReactNode;
}

/**
 * A tooltip beside `anchor`, or docked across `dock`, kept inside the
 * window. It is drawn over the whole page, so no panel's edge clips it, and it lets the pointer through
 * to what lies under it.
 */
export function Tooltip({ id, anchor, dock, children }: TooltipProps) {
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
    const place =
      dock === undefined
        ? placeTooltip(anchor, size, viewport)
        : dockTooltip(dock, anchor, size, viewport);
    tooltip.style.left = `${String(place.left)}px`;
    tooltip.style.top = `${String(place.top)}px`;
    tooltip.style.visibility = "visible";
  }, [anchor, dock]);

  return createPortal(
    <div
      ref={ref}
      id={id}
      role="tooltip"
      className={dock === undefined ? "tooltip" : "tooltip tooltip--docked"}
      style={dock === undefined ? undefined : { width: dockedWidth(dock) }}
    >
      {children}
    </div>,
    document.body,
  );
}
