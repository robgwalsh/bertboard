/**
 * The NES's 72-pin cartridge connector: what each pin carries, and how the
 * pins line up where the mainboard drawing shows them.
 *
 * On a front-loader, pins 1 to 36 are the connector's top row and meet the
 * cartridge's label side; seen from above with the cartridge towards the
 * console's front, they run from 1 at the left to 36 at the right. Pins 37
 * to 72 are the bottom row, each behind the pin 36 below its number. So the
 * drawing shows 36 contacts, each a column of two pins.
 *
 * - https://www.nesdev.org/wiki/Cartridge_connector
 */

import type { Signal } from "../boards/types";
import type { Tone } from "./dies/die";
import type { WireLoad, Wire } from "./xray-model";

/**
 * What a pin carries: the console signals the Board Library's taps name,
 * and the rest of the connector.
 */
export type PinSignal =
  | Exclude<Signal, "audio">
  | "ppu-data"
  | "expansion" // EXP 0-9, which run on to the expansion port
  | "cic" // the lockout chips' four lines
  | "clock" // the master clock, divided
  | "power"; // +5V and ground

/** One pin: its number and what the NESdev wiki calls it. */
export interface Pin {
  readonly number: number;
  readonly name: string;
  readonly signal: PinSignal;
}

function pin(number: number, name: string, signal: PinSignal): Pin {
  return { number, name, signal };
}

/** `count` pins from `first`, named `prefix` with numbers from `from` stepping by `step`. */
function run(
  first: number,
  count: number,
  prefix: string,
  from: number,
  step: 1 | -1,
  signal: PinSignal,
): Pin[] {
  return Array.from({ length: count }, (_, index) =>
    pin(first + index, `${prefix}${String(from + step * index)}`, signal),
  );
}

/** Every pin, 1 to 72, as the NESdev wiki's table lists them. */
export const PINS: readonly Pin[] = [
  pin(1, "GND", "power"),
  ...run(2, 12, "CPU A", 11, -1, "cpu-address"),
  pin(14, "CPU R/W", "cpu-rw"),
  pin(15, "/IRQ", "irq"),
  ...run(16, 5, "EXP ", 0, 1, "expansion"),
  pin(21, "PPU /RD", "ppu-rd"),
  pin(22, "CIRAM A10", "ciram-a10"),
  ...run(23, 7, "PPU A", 6, -1, "ppu-address"),
  ...run(30, 4, "PPU D", 0, 1, "ppu-data"),
  pin(34, "CIC toPak", "cic"),
  pin(35, "CIC toMB", "cic"),
  pin(36, "+5V", "power"),
  pin(37, "SYSTEM CLK", "clock"),
  pin(38, "M2", "m2"),
  ...run(39, 3, "CPU A", 12, 1, "cpu-address"),
  ...run(42, 8, "CPU D", 7, -1, "cpu-data"),
  pin(50, "/ROMSEL", "romsel"),
  ...run(51, 5, "EXP ", 9, -1, "expansion"),
  pin(56, "PPU /WR", "ppu-wr"),
  pin(57, "CIRAM /CE", "ciram-ce"),
  // The PPU's A13, inverted: what most boards wire to CIRAM /CE.
  pin(58, "PPU /A13", "ppu-address"),
  ...run(59, 3, "PPU A", 7, 1, "ppu-address"),
  // A11 comes before A10 on the NES.
  pin(62, "PPU A11", "ppu-address"),
  pin(63, "PPU A10", "ppu-address"),
  ...run(64, 2, "PPU A", 12, 1, "ppu-address"),
  ...run(66, 4, "PPU D", 7, -1, "ppu-data"),
  pin(70, "CIC +RST", "cic"),
  pin(71, "CIC CLK", "cic"),
  pin(72, "GND", "power"),
];

/** Pins in a row of the connector. */
export const ROW = 36;

/** One contact as drawn: the top row's pin, and the bottom row's behind it. */
export interface Column {
  readonly front: Pin;
  readonly back: Pin;
}

function pinNumbered(number: number): Pin {
  const found = PINS[number - 1];
  if (found?.number !== number) {
    throw new Error(`The pin table has no pin ${String(number)} in its place`);
  }
  return found;
}

/** The contacts from left to right. */
export const COLUMNS: readonly Column[] = Array.from({ length: ROW }, (_, index) => ({
  front: pinNumbered(index + 1),
  back: pinNumbered(index + 1 + ROW),
}));

/** A run of neighbouring pins in one row that carry one kind of signal, named for the drawing. */
export interface PinGroup {
  readonly row: "front" | "back";
  /** The first and last columns, from 0. */
  readonly first: number;
  readonly last: number;
  /** Its name in a few letters, such as `CPU A11–A0`; the pins' own names say the rest. */
  readonly name: string;
}

function group(row: "front" | "back", first: number, last: number, name: string): PinGroup {
  return { row, first, last, name };
}

/** Each row's pins in runs, left to right, covering every column. */
export const PIN_GROUPS: readonly PinGroup[] = [
  group("front", 0, 0, "GND"),
  group("front", 1, 12, "CPU A11–A0"),
  group("front", 13, 13, "R/W"),
  group("front", 14, 14, "/IRQ"),
  group("front", 15, 19, "EXP 0–4"),
  group("front", 20, 20, "/RD"),
  group("front", 21, 21, "CIRAM A10"),
  group("front", 22, 28, "PPU A6–A0"),
  group("front", 29, 32, "PPU D0–D3"),
  group("front", 33, 34, "CIC"),
  group("front", 35, 35, "+5V"),
  group("back", 0, 0, "CLK"),
  group("back", 1, 1, "M2"),
  group("back", 2, 4, "CPU A12–A14"),
  group("back", 5, 12, "CPU D7–D0"),
  group("back", 13, 13, "/ROMSEL"),
  group("back", 14, 18, "EXP 9–5"),
  group("back", 19, 19, "/WR"),
  group("back", 20, 20, "CIRAM /CE"),
  group("back", 21, 21, "PPU /A13"),
  group("back", 22, 28, "PPU A7–A13"),
  group("back", 29, 32, "PPU D7–D4"),
  group("back", 33, 34, "CIC"),
  group("back", 35, 35, "GND"),
];

/** The pins of `group`, left to right. */
export function pinsOf(group: PinGroup): Pin[] {
  return COLUMNS.slice(group.first, group.last + 1).map((column) => column[group.row]);
}

/** The colour of a pin's signal: whose bus it belongs to. */
export function toneOfPin(signal: PinSignal): Tone {
  switch (signal) {
    case "cpu-address":
    case "cpu-data":
    case "cpu-rw":
    case "m2":
    case "romsel":
      return "cpu";
    case "ppu-address":
    case "ppu-data":
    case "ppu-rd":
    case "ppu-wr":
      return "ppu";
    case "irq":
      return "nmi";
    case "ciram-a10":
    case "ciram-ce":
      return "wram";
    case "expansion":
    case "cic":
    case "clock":
    case "power":
      return "glue";
  }
}

/** The wire on the mainboard whose traffic a pin carries, if it carries any the drawing counts. */
function wireOf(signal: PinSignal): Wire | undefined {
  switch (signal) {
    case "cpu-address":
    case "cpu-data":
    case "cpu-rw":
    case "m2":
    case "romsel":
      return "prg";
    case "ppu-address":
    case "ppu-data":
    case "ppu-rd":
    case "ppu-wr":
      return "chr";
    case "ciram-a10":
    case "ciram-ce":
      return "vram";
    case "irq":
    case "expansion":
    case "cic":
    case "clock":
    case "power":
      return undefined;
  }
}

/**
 * How busy a pin's signal was in a frame, from the wire that carries the
 * same bytes: the CPU's pins with the program's, the PPU's with the tiles',
 * and CIRAM's with the nametables', which the cartridge routes.
 */
export function pinLevel(signal: PinSignal, loads: Readonly<Record<Wire, WireLoad>>): number {
  const wire = wireOf(signal);
  return wire === undefined ? 0 : loads[wire].level;
}
