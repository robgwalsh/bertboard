/**
 * A chip's package cut open, as the Hardware panel draws an opened chip: the
 * same long plastic body, notch and two rows of pins as on the mainboard,
 * and inside it what the plastic hides: the die, far smaller than its
 * package, and the metal fingers (the lead frame) that carry each pin in to
 * a gold wire, thinner than a hair, bonded to one of the die's pads.
 *
 * Which pad each pin is wired to, and where the pads are, is the chip's own.
 * The die is drawn larger than it is, to show what is on it, and the
 * fingers' shape is the usual one, not traced: no photograph of these
 * packages' insides was found.
 */

import type { Box } from "./die";
import { tenths, type Spot } from "./silicon";

/** One pin, all the way in: the pin, its finger, its bond wire and its pad. */
export interface PackagePin {
  readonly number: number;
  /** The pin outside the body. */
  readonly pin: Box;
  readonly below: boolean;
  /** Its finger's corners, from the body's edge to its tip by the die. */
  readonly lead: readonly Spot[];
  /** The bond pad on the die. */
  readonly pad: Box;
}

/** A package drawn cut open. */
export interface OpenPackage {
  readonly body: Box;
  readonly die: Box;
  readonly pins: readonly PackagePin[];
}

/** The sizes of a package's parts, in its drawing's units. */
export const PACKAGE = {
  /** How far a pin stands out of the body, and how wide it is. */
  pinLength: 40,
  pinWidth: 62,
  /** How wide a finger is drawn: thinner than a real one, so it does not outweigh the die's fine wires. */
  leadWidth: 5,
  /** How wide the way along a finger is to the pointer. */
  leadReach: 24,
  /** How far a finger's tip stops from the die. */
  tipGap: 38,
  /** How far apart fingers run beside each other. */
  lane: 22,
  /** The room round the body for the pins and their names. */
  margin: 96,
} as const;

type Edge = "left" | "right" | "top" | "bottom";

const middleOf = (box: Box): Spot => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });

/** Which edge of the die a pad is by. */
function edgeOf(die: Box, pad: Spot): Edge {
  const away: readonly (readonly [Edge, number])[] = [
    ["left", pad.x - die.x],
    ["right", die.x + die.width - pad.x],
    ["top", pad.y - die.y],
    ["bottom", die.y + die.height - pad.y],
  ];
  return away.reduce((nearest, each) => (each[1] < nearest[1] ? each : nearest))[0];
}

/** Where the finger for `pad` ends: straight out from it, just off the die. */
function tipOf(die: Box, pad: Spot, edge: Edge): Spot {
  switch (edge) {
    case "left":
      return { x: die.x - PACKAGE.tipGap, y: pad.y };
    case "right":
      return { x: die.x + die.width + PACKAGE.tipGap, y: pad.y };
    case "top":
      return { x: pad.x, y: die.y - PACKAGE.tipGap };
    case "bottom":
      return { x: pad.x, y: die.y + die.height + PACKAGE.tipGap };
  }
}

/** The x of pin `number`'s middle, on a package of `count` pins: pin 1 at the bottom left, along the bottom, and back along the top. */
function pinX(body: Box, count: number, number: number): number {
  const row = count / 2;
  const along = number <= row ? number - 1 : count - number;
  return body.x + (body.width / row) * (along + 0.5);
}

/**
 * The package `body` cut open round `die`, whose bond pads are `pads`, by
 * pin. A finger to a pad on the die's left or right runs straight in from
 * its pin and turns once; one to a pad facing its own row of pins runs
 * along a lane of its own, the furthest pin's nearest the die, so that none
 * cross.
 */
export function openPackage(body: Box, die: Box, pads: readonly Box[]): OpenPackage {
  const count = pads.length;
  const runs = pads.map((pad, index) => {
    const number = index + 1;
    const edge = edgeOf(die, middleOf(pad));
    return {
      number,
      pad,
      edge,
      below: number <= count / 2,
      x: pinX(body, count, number),
      tip: tipOf(die, middleOf(pad), edge),
    };
  });
  const pins = runs.map(({ number, pad, edge, below, x, tip }): PackagePin => {
    const start: Spot = { x, y: below ? body.y + body.height : body.y };
    const facing = edge === (below ? "bottom" : "top");
    const lead = [start];
    if (!facing) {
      lead.push({ x, y: tip.y });
    } else if (Math.abs(tip.x - x) > PACKAGE.lane / 2) {
      // Lanes are shared by fingers that go the same way along: those that go further lie nearer the die.
      const further = runs.filter(
        (other) =>
          other.below === below &&
          other.edge === edge &&
          Math.sign(other.tip.x - other.x) === Math.sign(tip.x - x) &&
          Math.abs(other.tip.x - other.x) > Math.abs(tip.x - x),
      ).length;
      const out = PACKAGE.tipGap + PACKAGE.lane * (further + 0.8);
      const y = below ? die.y + die.height + out : die.y - out;
      lead.push({ x, y }, { x: tip.x, y });
    }
    lead.push(tip);
    return {
      number,
      pad,
      below,
      lead,
      pin: {
        x: x - PACKAGE.pinWidth / 2,
        y: below ? body.y + body.height : body.y - PACKAGE.pinLength,
        width: PACKAGE.pinWidth,
        height: PACKAGE.pinLength,
      },
    };
  });
  return { body, die, pins };
}

/** How much of a corner a finger's bend cuts off. */
const CHAMFER = 14;

/** `points` as a path whose corners are cut off at 45 degrees, as stamped metal's are. */
export function chamfered(points: readonly Spot[]): string {
  return points
    .map((point, index) => {
      const before = points[index - 1];
      const after = points[index + 1];
      if (before === undefined) {
        return `M${tenths(point.x)} ${tenths(point.y)}`;
      }
      if (after === undefined) {
        return `L${tenths(point.x)} ${tenths(point.y)}`;
      }
      const toward = (other: Spot) => {
        const length = Math.hypot(other.x - point.x, other.y - point.y);
        const share = length === 0 ? 0 : Math.min(CHAMFER, length / 2) / length;
        return `L${tenths(point.x + (other.x - point.x) * share)} ${tenths(point.y + (other.y - point.y) * share)}`;
      };
      return toward(before) + toward(after);
    })
    .join("");
}

/** Where a pin's bond wire runs: from its finger's tip to its pad. */
export function bondWire(pin: PackagePin): readonly [Spot, Spot] {
  const tip = pin.lead.at(-1) ?? middleOf(pin.pin);
  return [tip, middleOf(pin.pad)];
}

/** The whole run from a pin to its pad, as one path to point at and to light. */
export function runPath(pin: PackagePin): string {
  const pad = middleOf(pin.pad);
  const foot = middleOf(pin.pin);
  return `M${tenths(foot.x)} ${tenths(foot.y)}${chamfered(pin.lead).replace("M", "L")}L${tenths(pad.x)} ${tenths(pad.y)}`;
}
