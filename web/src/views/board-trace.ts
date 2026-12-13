/**
 * What was traced from a photograph of a circuit board, for the Hardware
 * panel's drawing of it, and how its tracks are routed. A board's tracing
 * (generated into `views/traced/` by `scripts/trace-board.sh` from
 * `scripts/boards/<board>.json`) is in the photograph's pixels: the places
 * of the parts the drawing draws, by name, the copper, pads and small
 * parts, and named marks. The drawing scales all of it by one factor, so it
 * is the board to scale.
 */

/** A point, in the photograph's pixels or the drawing's units. */
export type Point = readonly [number, number];
/** A circle: its middle, then its radius. */
export type Circle = readonly [number, number, number];

/** A box in the photograph's pixels: left, top, width, height. */
export type PhotoBox = readonly [number, number, number, number];

/** What a small part traced from a photograph is. */
export type TracedKind =
  | "ceramic"
  | "disc"
  | "electrolytic"
  | "can"
  | "trimmer"
  | "resistor"
  | "network"
  | "empty"
  | "transistor"
  | "axial"
  | "ferrite"
  | "inductor"
  | "resonator"
  | "smd";

/** The colours of the tiny parts mounted on a board's solder side. */
export type SmdColour = "red" | "blue" | "brown" | "tan" | "orange" | "black";

/** A small part as traced: where its centre is in the photograph, and what the photograph shows of it. */
export interface TracedPart {
  readonly kind: TracedKind;
  /** Its designator; absent where the photograph does not show it. */
  readonly ref?: string;
  readonly at: Point;
  readonly vertical?: boolean;
  /** A resistor's value in ohms, as printed beside it. */
  readonly ohms?: number;
  /** The value printed in the white box of a footprint the board leaves empty. */
  readonly label?: string;
  /** A resistor network's length, in the photograph's pixels. */
  readonly length?: number;
  readonly blue?: boolean;
  /** Where its two legs are soldered to the board, where the photograph shows both joints. */
  readonly legs?: readonly Point[];
  /** A tiny solder-side part's colour. */
  readonly colour?: SmdColour;
}

/**
 * A printed label, its text confirmed by review and its place fitted to the
 * photograph's printing: drawn in our stroke font (`stroke-font.ts`).
 */
export interface TracedLabel {
  readonly text: string;
  /** Its middle. */
  readonly at: Point;
  /** Its capitals' height. */
  readonly size: number;
  /** Degrees clockwise, from reading left to right. */
  readonly angle: number;
  /** Its glyphs' cell width, in capital heights. */
  readonly advance: number;
  /** Its ink's stroke width. */
  readonly width: number;
  /** How far, on average, its strokes and the printing's ink lie from each other, in capital heights. */
  readonly fit: number;
}

/** One region of a board, as traced from its photograph, in the photograph's pixels. */
export interface TracedBoard {
  /** The box round each part the drawing draws, by the drawing's name for it. */
  readonly places: Readonly<Record<string, PhotoBox>>;
  /** Named points: the jacks' middles. */
  readonly marks: Readonly<Record<string, Point>>;
  /** The plated holes in the shield's tinned bands. */
  readonly holes: readonly Point[];
  /** The bare holes the board is screwed down through, each to the middle of the bevel round it. */
  readonly screws: readonly Circle[];
  readonly parts: readonly TracedPart[];
  /** The board's edge, traced where the board is not its box; empty where it is. */
  readonly outline: readonly Point[];
  /** Plated contacts, such as an edge connector's fingers: each one's corners, in order round it. */
  readonly contacts: readonly (readonly Point[])[];
  /** Bare metal, tinned copper where a shield is soldered on: each area's outline, then its holes. */
  readonly plating: readonly (readonly (readonly Point[])[])[];
  /** The bare metal a board is mounted in, beside it (a can's walls, its brackets, its jacks' barrels): each piece's outline, then its holes. */
  readonly frame: readonly (readonly (readonly Point[])[])[];
  /** Printing that is a filled shape, not a line: each one's outline, then its holes. */
  readonly patches: readonly (readonly (readonly Point[])[])[];
  /** Broad copper: each pour's outline, then its holes. */
  readonly pours: readonly (readonly (readonly Point[])[])[];
  /** Narrow copper: each track's centreline. */
  readonly traces: readonly (readonly Point[])[];
  /** How wide each track is, in the photograph's pixels, in the order of `traces`. */
  readonly traceWidths: readonly number[];
  /** How wide the tracks usually are (their median), in the photograph's pixels. */
  readonly trackWidth: number;
  /** Solder pads: vias, and the pads beside parts. */
  readonly pads: readonly Point[];
  /** The traced pads' median radius. */
  readonly padRadius: number;
  /** Whether the copper's edges are curves, as on a board laid out by hand, and not legs at 0°, 45° and 90°. */
  readonly curved: boolean;
  /** A solder side's joints and fills of solder, each one's outline; none where the solder is pads. */
  readonly solder: readonly (readonly Point[])[];
  /** The white printing that is not a label, as its strokes' centrelines; none where the board is drawn over it or leaves it out. */
  readonly silk: readonly (readonly Point[])[];
  /** How wide the printing's strokes are. */
  readonly silkWidth: number;
  readonly labels: readonly TracedLabel[];
}

/** One of the eight directions a board's tracks run in, as a unit vector. */
function snapped([dx, dy]: Point): Point {
  const step = Math.PI / 4;
  const angle = Math.round(Math.atan2(dy, dx) / step) * step;
  return [Math.cos(angle), Math.sin(angle)];
}

/** Where the lines through `a` along `da` and through `b` along `db` cross; undefined if they are parallel. */
function crossing(a: Point, da: Point, b: Point, db: Point): Point | undefined {
  const det = da[0] * db[1] - da[1] * db[0];
  if (Math.abs(det) < 1e-9) {
    return undefined;
  }
  const along = ((b[0] - a[0]) * db[1] - (b[1] - a[1]) * db[0]) / det;
  return [a[0] + da[0] * along, a[1] + da[1] * along];
}

/** The point on the line through `origin` along the unit vector `direction` nearest `point`. */
function project(point: Point, origin: Point, direction: Point): Point {
  const along = (point[0] - origin[0]) * direction[0] + (point[1] - origin[1]) * direction[1];
  return [origin[0] + direction[0] * along, origin[1] + direction[1] * along];
}

/** How far, in the units of the points routed, a corner may move from the bend it squares before the bend is kept as two corners. */
const CORNER_REACH = 4;

/**
 * A polyline routed as boards are, at 0°, 45° and 90°: each leg turned to the
 * nearest of those directions about its own middle, so it stays on the track
 * it follows, and the corners put where neighbouring legs meet. Legs that
 * turn the same way are one leg. Where two legs would meet far from the bend
 * between them (nearly parallel ones), each ends at the bend instead, joined
 * by a short leg.
 */
export function octilinear(points: readonly Point[], reach = CORNER_REACH): Point[] {
  // The legs: runs of segments that snap to the same direction, each on the
  // line in that direction through the runs' middles, weighted by length.
  const legs: { direction: Point; middle: Point; weight: number; end: Point }[] = [];
  points.slice(1).forEach((end, index) => {
    const start = points[index];
    if (start === undefined) {
      return;
    }
    const length = Math.hypot(end[0] - start[0], end[1] - start[1]);
    if (length === 0) {
      return;
    }
    const direction = snapped([end[0] - start[0], end[1] - start[1]]);
    const middle: Point = [(start[0] + end[0]) / 2, (start[1] + end[1]) / 2];
    const leg = legs.at(-1);
    if (
      leg !== undefined &&
      Math.abs(leg.direction[0] - direction[0]) + Math.abs(leg.direction[1] - direction[1]) < 1e-9
    ) {
      const weight = leg.weight + length;
      leg.middle = [
        (leg.middle[0] * leg.weight + middle[0] * length) / weight,
        (leg.middle[1] * leg.weight + middle[1] * length) / weight,
      ];
      leg.weight = weight;
      leg.end = end;
    } else {
      legs.push({ direction, middle, weight: length, end });
    }
  });
  const [first] = legs;
  const last = legs.at(-1);
  const start = points[0];
  const end = points.at(-1);
  if (first === undefined || last === undefined || start === undefined || end === undefined) {
    return [...points];
  }
  const out: Point[] = [project(start, first.middle, first.direction)];
  legs.slice(1).forEach((leg, index) => {
    const before = legs[index];
    if (before === undefined) {
      return;
    }
    // The bend the two legs square: where the first ends, on its own line.
    const bend = project(before.end, before.middle, before.direction);
    const corner = crossing(before.middle, before.direction, leg.middle, leg.direction);
    if (corner !== undefined && Math.hypot(corner[0] - bend[0], corner[1] - bend[1]) <= reach) {
      out.push(corner);
    } else {
      out.push(bend, project(bend, leg.middle, leg.direction));
    }
  });
  out.push(project(end, last.middle, last.direction));
  return out;
}

/** A polyline's length. */
export function lengthOf(points: readonly Point[]): number {
  let total = 0;
  for (let index = 1; index < points.length; index++) {
    const a = points[index - 1];
    const b = points[index];
    if (a !== undefined && b !== undefined) {
      total += Math.hypot(b[0] - a[0], b[1] - a[1]);
    }
  }
  return total;
}

/** Rounds a point to tenths, so the generated paths stay short. */
export const tenths = ([x, y]: Point): Point => [Math.round(x * 10) / 10, Math.round(y * 10) / 10];

/**
 * `points` as a path with its corners rounded: each leg runs straight, and
 * each corner is a curve from `radius` before it to `radius` after it, or
 * from the middles of its legs where they are shorter, so a run of short
 * legs is one smooth curve and a long edge stays straight. Closed into a
 * ring, or open with its ends as given.
 */
export function curveOf(points: readonly Point[], radius: number, closed = false): string {
  const count = points.length;
  if (count < 3) {
    return pathOf(points, closed);
  }
  const text = ([x, y]: Point) =>
    `${String(Math.round(x * 10) / 10)} ${String(Math.round(y * 10) / 10)}`;
  const at = (index: number): Point => points[(index + count) % count] ?? [0, 0];
  /** The point on the leg from `from` towards `to`, `radius` along it or at its middle. */
  const along = (from: Point, to: Point): Point => {
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const share = length === 0 ? 0 : Math.min(radius / length, 0.5);
    return [from[0] + (to[0] - from[0]) * share, from[1] + (to[1] - from[1]) * share];
  };
  const corners = closed
    ? points.map((_, index) => index)
    : points.slice(1, -1).map((_, index) => index + 1);
  const start = closed ? along(at(0), at(-1)) : at(0);
  const curves = corners.map(
    (index) =>
      `L${text(along(at(index), at(index - 1)))}Q${text(at(index))} ${text(along(at(index), at(index + 1)))}`,
  );
  return `M${text(start)}${curves.join("")}${closed ? "Z" : `L${text(at(count - 1))}`}`;
}

/** A polyline as a path: moves and lines. */
export function pathOf(points: readonly Point[], closed = false): string {
  const d = points
    .map(([x, y], index) => `${index === 0 ? "M" : "L"}${String(x)} ${String(y)}`)
    .join("");
  return closed ? `${d}Z` : d;
}
