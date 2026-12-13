/**
 * What the board lights while a part or a pin of it is pointed at, and at
 * each stop of a signal's tour: parts to outline, pins to dot, and straight
 * lines between places that share a net.
 */

import type { Box, Tone } from "../dies/die";
import {
  CIRCUIT_PLACES,
  boxOf,
  isSupplyPin,
  joinedTo,
  linksBetween,
  netOf,
  placeSpot,
  splitPin,
  spotOf,
  type Link,
  type Spot,
} from "./netlist";
import { CIRCUITS, PART_NOTES, type Circuit } from "./nes-cpu-07";
import type { Signal } from "./signals";

/** Places lit together in one colour. */
export interface Lights {
  readonly tone: Tone;
  readonly boxes: readonly Box[];
  readonly dots: readonly Spot[];
  readonly links: readonly Link[];
}

const PART = "part:";
const PIN = "pin:";

/** The tooltip key of the small part `ref`. */
export const partKeyOf = (ref: string) => `${PART}${ref}`;
/** The tooltip key of a chip's pin. */
export const pinKeyOf = (pin: string) => `${PIN}${pin}`;

/** The circuits of the parts that are not in the netlist's notes, by their tooltip keys. */
const SUPPORT_CIRCUITS: Readonly<Partial<Record<string, Circuit>>> = {
  crystal: "clock",
  cic: "lockout",
  panel: "lockout",
  buffers: "pads",
  port1: "pads",
  port2: "pads",
};

/** Whether a place is drawn as an outlined part rather than a dot on a pin: not a chip's or a connector's pin. */
function isWholePart(place: string): boolean {
  return !/^[UP]\d+\./.test(place);
}

function boxesOf(places: readonly string[]): readonly Box[] {
  return places.filter(isWholePart).flatMap((place) => boxOf(splitPin(place).ref) ?? []);
}

/** `spots` without repeats: the cartridge connector draws two pins, one behind the other, as one contact. */
function distinct(spots: readonly Spot[]): readonly Spot[] {
  return [...new Map(spots.map((spot) => [`${String(spot.x)},${String(spot.y)}`, spot])).values()];
}

function dotsOf(places: readonly string[]): readonly Spot[] {
  return distinct(
    places.filter((place) => !isWholePart(place)).flatMap((place) => spotOf(place) ?? []),
  );
}

/** A pin, what it is wired to, and the lines between; a supply's pin alone. */
function pinLights(pin: string): Lights {
  const joined = isSupplyPin(pin) ? [] : joinedTo(pin);
  const circuit = netOf(pin)?.circuit;
  return {
    tone: circuit === undefined ? "cpu" : CIRCUITS[circuit].tone,
    boxes: boxesOf(joined),
    dots: dotsOf([pin, ...joined]),
    links: linksBetween([pin], joined),
  };
}

function circuitLights(circuit: Circuit): Lights {
  const { tone, parts, pins } = CIRCUIT_PLACES[circuit];
  return {
    tone,
    boxes: parts.map(({ box }) => box),
    dots: distinct(pins.map(({ spot }) => spot)),
    links: [],
  };
}

/** What to light while the part whose tooltip key is `key` is pointed at; undefined for a part that lights nothing else. */
export function lightsFor(key: string): Lights | undefined {
  if (key.startsWith(PIN)) {
    return pinLights(key.slice(PIN.length));
  }
  const circuit = key.startsWith(PART)
    ? PART_NOTES[key.slice(PART.length)]?.circuit
    : SUPPORT_CIRCUITS[key.split(":")[0] ?? ""];
  return circuit === undefined ? undefined : circuitLights(circuit);
}

/** A tour at its stop `index`: where the signal is now, with the lines that brought it, and where it has been. */
export function tourLights(
  signal: Signal,
  index: number,
): { readonly now: Lights; readonly before: Lights } {
  const { tone } = CIRCUITS[signal.circuit];
  const lights = signal.stops.slice(0, index + 1).map((stop, at): Lights => {
    const earlier = signal.stops.slice(0, at).flatMap((each) => each.places);
    return {
      tone,
      boxes: boxesOf(stop.places),
      dots: dotsOf(stop.places),
      links: [
        ...linksBetween(earlier, stop.places),
        // And between the stop's own places, each pair once.
        ...stop.places.flatMap((place, index) =>
          linksBetween([place], stop.places.slice(index + 1)),
        ),
      ],
    };
  });
  const before = lights.slice(0, -1);
  return {
    now: lights.at(-1) ?? { tone, boxes: [], dots: [], links: [] },
    before: {
      tone,
      boxes: before.flatMap((each) => each.boxes),
      dots: before.flatMap((each) => each.dots),
      links: before.flatMap((each) => each.links),
    },
  };
}

/** The box round everything a stop lights, in the drawing's units. */
export function stopBounds(places: readonly string[]): Box {
  const spots = places.flatMap((place) => placeSpot(place) ?? []);
  const xs = spots.map((spot) => spot.x);
  const ys = spots.map((spot) => spot.y);
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}
