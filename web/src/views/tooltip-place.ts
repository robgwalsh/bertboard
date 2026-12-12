/** A box on the page, in viewport pixels. */
export interface Box {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface Size {
  readonly width: number;
  readonly height: number;
}

export interface Point {
  readonly left: number;
  readonly top: number;
}

/** Pixels between a tooltip and what it describes, and between it and the window's edge. */
export const TOOLTIP_GAP = 8;

function clamp(value: number, low: number, high: number): number {
  return Math.min(Math.max(value, low), Math.max(low, high));
}

/** Which side of its anchor a tooltip goes on when it fits there. */
export type Side = "below" | "above";

/**
 * Where a tooltip of `size` goes for something at `anchor`: on the `side`
 * asked for (below unless told otherwise) if it fits, else the other side,
 * else whichever side has more room; centred on the anchor, and kept inside
 * `viewport` as far as its size allows.
 */
export function placeTooltip(anchor: Box, size: Size, viewport: Size, side: Side = "below"): Point {
  const below = anchor.top + anchor.height + TOOLTIP_GAP;
  const above = anchor.top - TOOLTIP_GAP - size.height;
  const roomBelow = viewport.height - TOOLTIP_GAP - below;
  const roomAbove = anchor.top - 2 * TOOLTIP_GAP;
  const [want, other, roomWanted, roomOther] =
    side === "below" ? [below, above, roomBelow, roomAbove] : [above, below, roomAbove, roomBelow];
  const top =
    size.height <= roomWanted || (size.height > roomOther && roomWanted >= roomOther)
      ? want
      : other;
  const left = anchor.left + anchor.width / 2 - size.width / 2;
  return {
    left: clamp(left, TOOLTIP_GAP, viewport.width - TOOLTIP_GAP - size.width),
    top: clamp(top, TOOLTIP_GAP, viewport.height - TOOLTIP_GAP - size.height),
  };
}

/** The widest a drawer grows: wide and short, so it covers little of the drawing's height. */
export const DRAWER_WIDTH = 800;

/** How wide a drawer centred on `frame` is: `DRAWER_WIDTH`, or the frame's width less a gap each side. */
export function drawerWidth(frame: Box): number {
  return Math.max(0, Math.min(DRAWER_WIDTH, frame.width - 2 * TOOLTIP_GAP));
}

/** The edge of the window a drawer comes out of. */
export type Edge = "top" | "bottom";

/** Where a drawer goes, and which edge it comes out of. */
export interface DrawerPlace extends Point {
  readonly edge: Edge;
}

const covers = (a: Box, b: Box) =>
  a.left < b.left + b.width &&
  b.left < a.left + a.width &&
  a.top < b.top + b.height &&
  b.top < a.top + a.height;

/**
 * Where a drawer of `size` goes for something at `anchor`: against the
 * window's bottom edge, or its top when the bottom would cover `anchor`, the
 * part it explains, and the top would not; centred across `frame`, and kept
 * inside `viewport` as far as its size allows.
 */
export function placeDrawer(frame: Box, anchor: Box, size: Size, viewport: Size): DrawerPlace {
  const left = clamp(
    frame.left + frame.width / 2 - size.width / 2,
    TOOLTIP_GAP,
    viewport.width - TOOLTIP_GAP - size.width,
  );
  const bottom = { left, top: Math.max(0, viewport.height - size.height), edge: "bottom" } as const;
  const top = { left, top: 0, edge: "top" } as const;
  // A gap's width round the drawer counts as covering, so it never touches the part.
  const reach = (place: Point) => ({
    left: place.left - TOOLTIP_GAP,
    top: place.top - TOOLTIP_GAP,
    width: size.width + 2 * TOOLTIP_GAP,
    height: size.height + 2 * TOOLTIP_GAP,
  });
  return covers(reach(bottom), anchor) && !covers(reach(top), anchor) ? top : bottom;
}
