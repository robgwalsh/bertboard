/**
 * The mainboard's netlist (`nes-cpu-07.ts`), looked up: the net a pin is on,
 * what else is on it, which circuit a part belongs to, and where on the
 * drawing each is. Connections are places to light and join, never a claim
 * about where the copper runs: the board's other side is not drawn.
 */

import { PINS, ROW } from "../cartridge-connector";
import type { Box, Tone } from "../dies/die";
import {
  BUFFERS,
  CHIP_SHAPES,
  CRYSTAL,
  DIODE_ARRAYS,
  EXPANSION,
  EXPANSION_CONTACTS,
  FRONT_PANEL,
  JACKS,
  LOGIC_CHIPS,
  PASSIVES,
  PLUGS,
  SLOT_PINOUT,
  type Package,
} from "../motherboard";
import { passiveBox } from "../traced-board";
import {
  CHIP_PINS,
  CIRCUITS,
  NETS,
  PART_NOTES,
  type ChipRef,
  type Circuit,
  type Net,
} from "./nes-cpu-07";

/** A point on the drawing. */
export interface Spot {
  readonly x: number;
  readonly y: number;
}

function logicChip(label: string): Package {
  const chip = LOGIC_CHIPS.find((each) => each.label === label);
  if (chip === undefined) {
    throw new Error(`The mainboard draws no chip "${label}"`);
  }
  return chip;
}

/** Each chip's package as drawn, and what to call it in a sentence. */
export const CHIPS: Readonly<
  Record<ChipRef, { readonly name: string; readonly shape: Package; readonly tone: Tone }>
> = {
  U1: { name: "work RAM", shape: CHIP_SHAPES.wram, tone: "wram" },
  U2: { name: "address latch", shape: CHIP_SHAPES.latch, tone: "glue" },
  U3: { name: "address decoder", shape: CHIP_SHAPES.decoder, tone: "glue" },
  U4: { name: "video RAM", shape: CHIP_SHAPES.vram, tone: "ppu" },
  U5: { name: "PPU", shape: CHIP_SHAPES.ppu, tone: "ppu" },
  U6: { name: "CPU", shape: CHIP_SHAPES.cpu, tone: "cpu" },
  U7: { name: "controller 1's buffer", shape: BUFFERS[0], tone: "pads" },
  U8: { name: "controller 2's buffer", shape: BUFFERS[1], tone: "pads" },
  U9: { name: "74HCU04", shape: logicChip("74HCU04"), tone: "glue" },
  U10: { name: "lockout chip", shape: logicChip("CIC 3193A"), tone: "nmi" },
};

/** The chips' designators, in order. */
export const CHIP_REFS = Object.keys(CHIP_PINS) as ChipRef[];

function isChip(ref: string): ref is ChipRef {
  return ref in CHIP_PINS;
}

/** A pin's part and number: `U6.1` is the CPU's first. */
export function splitPin(pin: string): { readonly ref: string; readonly number: number } {
  const [ref = "", number = ""] = pin.split(".");
  return { ref, number: Number(number) };
}

const NET_OF: ReadonlyMap<string, Net> = new Map(
  NETS.flatMap((net) => net.pins.map((pin) => [pin, net] as const)),
);

/** The net `pin` is on; undefined for one joined to nothing. */
export function netOf(pin: string): Net | undefined {
  return NET_OF.get(pin);
}

/** The nets any pin of the part `ref` is on. */
function netsOfPart(ref: string): readonly Net[] {
  return NETS.filter((net) => net.pins.some((pin) => splitPin(pin).ref === ref));
}

/** Whether a net is a supply, which joins nearly everything and so says nothing about what works with what. */
function isSupply(net: Net): boolean {
  return net.circuit === "power";
}

/** What a chip's pin is called; undefined for a pin of anything else. */
export function pinName(pin: string): string | undefined {
  const { ref, number } = splitPin(pin);
  return isChip(ref) ? CHIP_PINS[ref][number - 1] : undefined;
}

/** How far the pins' middles stand out of their package. */
const PIN_OUT = 2;

/**
 * Where the pin `number` of a two-row package is: pin 1 at the bottom left,
 * beside the notch, along the bottom and back along the top.
 */
function dipPin(shape: Package, number: number): Spot {
  const below = number <= shape.pins;
  const along = below ? number - 1 : 2 * shape.pins - number;
  return {
    x: shape.x + (shape.width / shape.pins) * (along + 0.5),
    y: below ? shape.y + shape.height + PIN_OUT : shape.y - PIN_OUT,
  };
}

const middleOf = (box: Box): Spot => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });

/** The front panel's pins down its connector from the top, 5 first, and how far across its box they are, as fractions of it. */
const PANEL_PINS = [0.87, 0.62, 0.45, 0.28, 0.12] as const;
const PANEL_ACROSS = 0.19;
/** A controller header's pins along it, 7 first: where the first is, how far apart they are, and how far in. */
const HEADER_PINS = { first: 0.13, pitch: 0.1243, depth: 0.82 } as const;

/** Where the drawing draws a pin of a connector. */
function connectorPin(ref: string, number: number): Spot | undefined {
  switch (ref) {
    case "P1": {
      const { mouth } = SLOT_PINOUT;
      const column = (number - 1) % ROW;
      return {
        x: mouth.x + (mouth.width / ROW) * (column + 0.5),
        y: mouth.y + mouth.height / 2,
      };
    }
    case "P2": {
      const along = number <= EXPANSION_CONTACTS ? number - 1 : 2 * EXPANSION_CONTACTS - number;
      const mouth = { x: EXPANSION.x + 10, width: EXPANSION.width - 20 };
      return {
        x: mouth.x + (mouth.width / EXPANSION_CONTACTS) * (along + 0.5),
        y: EXPANSION.y + 25,
      };
    }
    // The modulator's cable: the picture and the sound go on to their jacks.
    case "P3":
      return number === 1 ? JACKS.video : number === 2 ? JACKS.audio : undefined;
    case "P4": {
      const [box] = PLUGS;
      const along = HEADER_PINS.first + HEADER_PINS.pitch * (7 - number);
      return { x: box.x + box.width * along, y: box.y + box.height * HEADER_PINS.depth };
    }
    case "P5": {
      const [, box] = PLUGS;
      const along = HEADER_PINS.first + HEADER_PINS.pitch * (7 - number);
      return { x: box.x + box.width * (1 - HEADER_PINS.depth), y: box.y + box.height * along };
    }
    case "P6": {
      const down = PANEL_PINS[number - 1];
      return down === undefined
        ? undefined
        : {
            x: FRONT_PANEL.x + FRONT_PANEL.width * PANEL_ACROSS,
            y: FRONT_PANEL.y + FRONT_PANEL.height * down,
          };
    }
    default:
      return undefined;
  }
}

/** The box the part `ref` is drawn in; undefined for one the drawing has not. */
export function boxOf(ref: string): Box | undefined {
  if (isChip(ref)) {
    return CHIPS[ref].shape;
  }
  if (ref === "X1") {
    return CRYSTAL;
  }
  const array = /^DA([1-4])$/.exec(ref)?.[1];
  if (array !== undefined) {
    return DIODE_ARRAYS[Number(array) - 1];
  }
  const passive = PASSIVES.find((part) => part.ref === ref);
  return passive && passiveBox(passive);
}

/**
 * Where a pin is drawn: a chip's or a connector's where it is, and a small
 * part's at the part's middle, as which of its legs is which is not known.
 */
export function spotOf(pin: string): Spot | undefined {
  const { ref, number } = splitPin(pin);
  if (isChip(ref)) {
    return dipPin(CHIPS[ref].shape, number);
  }
  const box = boxOf(ref);
  return box === undefined ? connectorPin(ref, number) : middleOf(box);
}

const CONNECTORS: Readonly<Partial<Record<string, string>>> = {
  P1: "cartridge",
  P2: "expansion port",
  P4: "controller port 1",
  P5: "controller port 2",
  P6: "front panel",
};

/** A pin in a sentence: `PPU pin 2 (D0)`, `cartridge pin 49 (CPU D0)`, `R4`. */
export function describePin(pin: string): string {
  const { ref, number } = splitPin(pin);
  if (isChip(ref)) {
    const name = pinName(pin);
    return `${CHIPS[ref].name} pin ${String(number)}${name === undefined ? "" : ` (${name})`}`;
  }
  if (ref === "P3") {
    return number === 1 ? "VIDEO jack" : number === 2 ? "AUDIO jack" : "RF modulator";
  }
  const connector = CONNECTORS[ref];
  if (connector === undefined) {
    return ref;
  }
  const name = ref === "P1" ? PINS[number - 1]?.name : undefined;
  return `${connector} pin ${String(number)}${name === undefined ? "" : ` (${name})`}`;
}

/** Whether `pin` is on a supply or ground, whose net joins too much to draw. */
export function isSupplyPin(pin: string): boolean {
  const net = netOf(pin);
  return net !== undefined && isSupply(net);
}

/** The other pins on `pin`'s net, small parts the board leaves out not among them. */
export function joinedTo(pin: string): readonly string[] {
  return (netOf(pin)?.pins ?? []).filter((other) => other !== pin && isFitted(splitPin(other).ref));
}

/** Whether the board has the part `ref`: not an empty footprint. */
function isFitted(ref: string): boolean {
  return PASSIVES.find((part) => part.ref === ref)?.kind !== "empty";
}

/** What of a circuit the drawing lights: its small parts' boxes, and its nets' pins on chips and connectors. */
export interface CircuitPlaces {
  readonly tone: Tone;
  readonly parts: readonly { readonly ref: string; readonly box: Box }[];
  readonly pins: readonly { readonly pin: string; readonly spot: Spot }[];
}

function circuitPlaces(circuit: Circuit): CircuitPlaces {
  const refs = Object.entries(PART_NOTES).flatMap(([ref, note]) =>
    note?.circuit === circuit && isFitted(ref) ? [ref] : [],
  );
  const parts = [...refs, ...(circuit === "clock" ? ["X1"] : [])].flatMap((ref) => {
    const box = boxOf(ref);
    return box === undefined ? [] : [{ ref, box }];
  });
  // The supplies reach every chip: only their own parts are lit.
  const nets = circuit === "power" ? [] : NETS.filter((net) => net.circuit === circuit);
  const pins = nets
    .flatMap((net) => net.pins)
    .filter((pin) => boxOf(splitPin(pin).ref) === undefined || isChip(splitPin(pin).ref))
    .flatMap((pin) => {
      const spot = spotOf(pin);
      return spot === undefined ? [] : [{ pin, spot }];
    });
  return { tone: CIRCUITS[circuit].tone, parts, pins };
}

/** What each circuit lights. */
export const CIRCUIT_PLACES: Readonly<Record<Circuit, CircuitPlaces>> = {
  clock: circuitPlaces("clock"),
  sound: circuitPlaces("sound"),
  video: circuitPlaces("video"),
  lockout: circuitPlaces("lockout"),
  pads: circuitPlaces("pads"),
  power: circuitPlaces("power"),
};

/** A line between two places that share a net. */
export interface Link {
  readonly from: Spot;
  readonly to: Spot;
}

/** The pins a tour's place stands for: a pin itself, or all of a part's. */
function pinsAt(place: string): readonly string[] {
  return place.includes(".")
    ? [place]
    : netsOfPart(place).flatMap((net) => net.pins.filter((pin) => splitPin(pin).ref === place));
}

/** Where a tour's place, a pin or a part, is drawn. */
export function placeSpot(place: string): Spot | undefined {
  if (place.includes(".")) {
    return spotOf(place);
  }
  const box = boxOf(place);
  return box && middleOf(box);
}

/** The lines between two sets of places, one for each pair that shares a net other than a supply. */
export function linksBetween(from: readonly string[], to: readonly string[]): readonly Link[] {
  return from.flatMap((start) => {
    const nets = new Set(pinsAt(start).map(netOf));
    return to.flatMap((end) => {
      const shared = pinsAt(end)
        .map(netOf)
        .some((net) => net !== undefined && !isSupply(net) && nets.has(net));
      const a = placeSpot(start);
      const b = placeSpot(end);
      return shared && a !== undefined && b !== undefined ? [{ from: a, to: b }] : [];
    });
  });
}
