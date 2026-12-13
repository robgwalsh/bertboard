/**
 * Any traced board, drawn to scale: everything a board's tracing holds
 * (`views/traced/<board>.ts`, in its photograph's pixels) scaled by one
 * factor into a frame of the drawing's own, so nothing bends. The tracks are
 * routed at 0°, 45° and 90° in the photograph's pixels, where the board's
 * tracks are square; the printing is its traced graphics and its labels in
 * our stroke font; the small parts are what the board's config measured.
 * A drawing of a particular board (`views/motherboard.ts` for the NES's)
 * builds on this with what the photograph does not show.
 */

import type { Box } from "./dies/die";
import {
  lengthOf,
  curveOf,
  octilinear,
  pathOf,
  tenths,
  type PhotoBox,
  type Point,
  type TracedBoard,
  type TracedKind,
  type TracedPart,
} from "./board-trace";
import { textLines } from "./stroke-font";

/** Where a traced board is drawn: the top left corner of its place `board`, and how wide that is drawn. */
export interface BoardFrame {
  readonly left: number;
  readonly top: number;
  readonly width: number;
}

/** What a small part on a board is. */
export type PassiveKind = Exclude<TracedKind, "smd">;

/**
 * A capacitor, resistor or other small part, drawn for the look of the board:
 * one the real board has, measured on its photograph and placed where the
 * photograph has it (a drawing may nudge it clear of what it draws over).
 */
export interface Passive {
  readonly kind: PassiveKind;
  /** Its designator as printed on the board; undefined where the photograph does not show it. */
  readonly ref: string | undefined;
  /** Its centre. */
  readonly x: number;
  readonly y: number;
  /** Whether it lies up and down the board rather than across. */
  readonly vertical: boolean;
  /** A resistor's value in ohms, from the value printed beside it, which its colour bands give. */
  readonly ohms: number | undefined;
  /** The value printed in a white box on an empty footprint, a part the board leaves out. */
  readonly label: string | undefined;
  /** A resistor network's length. */
  readonly length: number | undefined;
  /** Whether its body is blue, where its kind's are usually not. */
  readonly blue: boolean;
  /**
   * Where its legs are soldered to the board, from its centre: none where
   * the photograph shows no joints. With the joints' radius.
   */
  readonly joints: readonly Point[];
  readonly jointRadius: number;
}

/**
 * The parts' sizes lying across a board, long side first, in the drawing's
 * units at the NES-CPU-07's scale (measured on its photograph); round parts
 * are as wide as they are long.
 */
const PART_SIZE: Readonly<Record<PassiveKind, readonly [number, number]>> = {
  ceramic: [16, 8],
  disc: [22, 22],
  electrolytic: [19, 19],
  can: [30, 15],
  trimmer: [20, 20],
  resistor: [28, 9],
  network: [40, 10],
  empty: [16, 5],
  transistor: [30, 10],
  axial: [18, 7],
  ferrite: [22, 15],
  inductor: [22, 9],
  resonator: [38, 18],
};

/** The type size of the value printed on an empty footprint, and the padding round it in its box. */
export const LABEL_SIZE = 7;
const LABEL_PADDING = 3;
/** How far an empty footprint's pads stand beyond its value's box. */
export const PAD_REACH = 5;

/** The box an empty footprint's printed value covers, centred on the footprint. */
export function labelBox(passive: Passive): Box | undefined {
  if (passive.label === undefined) {
    return undefined;
  }
  const long = passive.label.length * LABEL_SIZE * 0.62 + 2 * LABEL_PADDING;
  const short = LABEL_SIZE + 3;
  const [width, height] = passive.vertical ? [short, long] : [long, short];
  return { x: passive.x - width / 2, y: passive.y - height / 2, width, height };
}

/** The box a passive covers. */
export function passiveBox(passive: Passive): Box {
  const label = labelBox(passive);
  const [long, short] = PART_SIZE[passive.kind];
  const length =
    label === undefined
      ? (passive.length ?? long)
      : Math.max(label.width, label.height) + 2 * PAD_REACH;
  const across = label === undefined ? short : Math.min(label.width, label.height);
  const [width, height] = passive.vertical ? [across, length] : [length, across];
  return { x: passive.x - width / 2, y: passive.y - height / 2, width, height };
}

/** Whether a part is round, so that it has no direction. */
export function isRound(kind: PassiveKind): boolean {
  return kind === "disc" || kind === "electrolytic" || kind === "trimmer";
}

/** Whether a part is a ceramic disc capacitor: the small dipped ones and the big discs alike. */
export function isCeramicDisc(kind: PassiveKind): boolean {
  return kind === "ceramic" || kind === "disc";
}

/** A resistor's colour bands for `ohms`: two digits, then the multiplier's power of ten. */
export function resistorBands(ohms: number): readonly [number, number, number] {
  const power = Math.floor(Math.log10(ohms)) - 1;
  const digits = Math.round(ohms / 10 ** power);
  return [Math.floor(digits / 10), digits % 10, power];
}

/** A traced part's key: its designator, or its kind and place in the photograph where the photograph hides it. */
export function partKey(part: TracedPart): string {
  return part.ref ?? `${part.kind}@${String(part.at[0])},${String(part.at[1])}`;
}

const isPassive = (part: TracedPart): part is TracedPart & { readonly kind: PassiveKind } =>
  part.kind !== "smd";

/** A printed label as drawn: its strokes in our stroke font, as one path, and their width. */
/** A track as drawn: its centreline's path and how wide the photograph shows it. */
export interface DrawnTrack {
  readonly d: string;
  readonly width: number;
}

export interface DrawnLabel {
  readonly text: string;
  readonly d: string;
  readonly width: number;
}

/** A traced board, drawn: everything in the drawing's units, paths as SVG path data. */
export interface TracedDrawing {
  /** How many of the drawing's units one of the photograph's pixels is. */
  readonly scale: number;
  /** A point of the photograph, where the drawing draws it. */
  readonly toBoard: (point: Point) => Point;
  /** Where the drawing draws the part the photograph's place `name` is. */
  readonly placed: (name: string) => Box;
  /** Where the drawing draws the photograph's mark `name`. */
  readonly marked: (name: string) => { readonly x: number; readonly y: number };
  /** The board's traced edge as a closed path; undefined where the board is its box. */
  readonly edge: string | undefined;
  /** The plated contacts, each a closed path. */
  readonly contacts: readonly string[];
  /** The bare metal, each area its outline and then its holes, filled even-odd. */
  readonly plating: readonly string[];
  /** The bare metal the board is mounted in, each piece its outline and then its holes, filled even-odd. */
  readonly frame: readonly string[];
  /** The printing's filled shapes, each its outline and then its holes, filled even-odd. */
  readonly patches: readonly string[];
  /** The copper's broad pours, each its outline and then its holes, filled even-odd. */
  readonly pours: readonly string[];
  /** The copper's tracks, routed at 0°, 45° and 90°, no speck and nothing off the board. */
  readonly copper: readonly DrawnTrack[];
  /** Every solder pad the photograph shows, and their radius. */
  readonly pads: readonly Point[];
  readonly padRadius: number;
  /** A solder side's joints and fills of solder. */
  readonly solder: readonly string[];
  /** The printing that is not a label, as one path of its strokes' centrelines, and their width. */
  readonly silk: string;
  readonly silkWidth: number;
  /** The printed labels, in our stroke font, each no thinner than the other printing. */
  readonly labels: readonly DrawnLabel[];
  /** The plated holes and their radius, and the bare holes it is screwed down through, with their radii. */
  readonly holes: readonly { readonly x: number; readonly y: number }[];
  readonly holeRadius: number;
  readonly screws: readonly { readonly x: number; readonly y: number; readonly r: number }[];
  /** Each small part where the photograph has it, with its key. */
  readonly passives: readonly { readonly key: string; readonly passive: Passive }[];
}

/** A plated hole's radius, with the ring of mask round it, in solder pads' radii. */
const HOLE_TO_PAD = 1.5;

/** A track shorter than this, in the drawing's units, is a speck, left out. */
const SHORTEST_TRACK = 2;

/** How far, in the photograph's pixels, a track's corner may move from the bend it squares. */
const PHOTO_CORNER_REACH = 18;

/** How far from a corner, in the drawing's units, a curved board's copper and a fill of solder start to turn. */
const CURVE_RADIUS = 1.5;

const tenth = (value: number) => Math.round(value * 10) / 10;

/**
 * `board` drawn into `frame`. Places are looked up in `board` and then in
 * `others`, the same photograph's other regions, which share its scale.
 * Its copper may run anywhere in the place named `within`: a region that is
 * not the photograph's main board names its own.
 */
export function drawTraced(
  board: TracedBoard,
  frame: BoardFrame,
  others: readonly TracedBoard[] = [],
  within = "board",
): TracedDrawing {
  const photoPlace = (name: string): PhotoBox => {
    const box = [board, ...others].map((region) => region.places[name]).find(Boolean);
    if (box === undefined) {
      throw new Error(`the tracing names no place "${name}"`);
    }
    return box;
  };
  const [originX, originY, boardWidth] = photoPlace("board");
  const scale = frame.width / boardWidth;
  const toBoard = ([x, y]: Point): Point => [
    frame.left + (x - originX) * scale,
    frame.top + (y - originY) * scale,
  ];
  const at = (point: Point) => tenths(toBoard(point));
  const areaOf = (shape: readonly (readonly Point[])[]) =>
    shape.map((ring) => pathOf(ring.map(at), true)).join("");
  const curvedAreaOf = (shape: readonly (readonly Point[])[]) =>
    shape.map((ring) => curveOf(ring.map(at), CURVE_RADIUS, true)).join("");
  const pointOf = (point: Point) => {
    const [x, y] = at(point);
    return { x, y };
  };
  const placed = (name: string): Box => {
    const [x, y, width, height] = photoPlace(name);
    const [left, top] = toBoard([x, y]);
    return {
      x: tenth(left),
      y: tenth(top),
      width: tenth(width * scale),
      height: tenth(height * scale),
    };
  };
  const marked = (name: string) => {
    const mark = board.marks[name];
    if (mark === undefined) {
      throw new Error(`the tracing names no mark "${name}"`);
    }
    return pointOf(mark);
  };

  // The board's box inside its edge, where copper may run.
  const box = placed(within);
  const isInside = ([x, y]: Point) =>
    x >= box.x + 2 && x <= box.x + box.width - 2 && y >= box.y + 2 && y <= box.y + box.height - 2;

  return {
    scale,
    toBoard,
    placed,
    marked,
    edge: board.outline.length > 0 ? pathOf(board.outline.map(at), true) : undefined,
    contacts: board.contacts.map((quad) => pathOf(quad.map(at), true)),
    plating: board.plating.map(areaOf),
    frame: board.frame.map(areaOf),
    patches: board.patches.map(areaOf),
    pours: board.pours.map(board.curved ? curvedAreaOf : areaOf),
    copper: board.traces.flatMap((trace, index) => {
      const points = (board.curved ? trace : octilinear(trace, PHOTO_CORNER_REACH)).map(at);
      const width = tenth((board.traceWidths[index] ?? board.trackWidth) * scale);
      return lengthOf(points) >= SHORTEST_TRACK && points.every(isInside)
        ? [{ d: board.curved ? curveOf(points, CURVE_RADIUS) : pathOf(points), width }]
        : [];
    }),
    pads: board.pads.map(at),
    padRadius: tenth(board.padRadius * scale),
    solder: board.solder.map((ring) => curveOf(ring.map(at), CURVE_RADIUS, true)),
    silk: board.silk.map((line) => pathOf(line.map(at))).join(""),
    silkWidth: tenth(board.silkWidth * scale),
    labels: board.labels.map((label) => ({
      text: label.text,
      d: textLines(label.text, {
        at: toBoard(label.at),
        size: label.size * scale,
        angle: label.angle,
        advance: label.advance,
      })
        .map((line) => pathOf(line.map(tenths)))
        .join(""),
      width: tenth(Math.max(label.width, board.silkWidth) * scale),
    })),
    holes: board.holes.map(pointOf),
    holeRadius: tenth(HOLE_TO_PAD * board.padRadius * scale),
    screws: board.screws.map(([x, y, r]) => ({ ...pointOf([x, y]), r: r * scale })),
    passives: board.parts.filter(isPassive).map((part) => {
      const [x, y] = toBoard(part.at);
      return {
        key: partKey(part),
        passive: {
          kind: part.kind,
          ref: part.ref,
          x: Math.round(x),
          y: Math.round(y),
          vertical: part.vertical ?? false,
          ohms: part.ohms,
          label: part.label,
          length: part.length === undefined ? undefined : Math.round(part.length * scale),
          blue: part.blue ?? false,
          joints: (part.legs ?? []).map((leg) => {
            const [legX, legY] = toBoard(leg);
            return tenths([legX - Math.round(x), legY - Math.round(y)]);
          }),
          jointRadius: tenth(board.padRadius * scale),
        },
      };
    }),
  };
}
