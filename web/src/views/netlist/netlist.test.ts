import { describe, expect, it } from "vitest";
import { DIODE_ARRAYS, MAINBOARD_CHIPS, LOGIC_CHIPS, PASSIVES } from "../motherboard";
import { CHIP_PINS, NETS, PART_NOTES, UNCONNECTED } from "./nes-cpu-07";
import {
  CHIPS,
  CHIP_REFS,
  boxOf,
  describePin,
  joinedTo,
  linksBetween,
  netOf,
  pinName,
  placeSpot,
  splitPin,
  spotOf,
} from "./netlist";
import { SIGNALS } from "./signals";

describe("the netlist", () => {
  it("has every chip the board draws, with a name for each of its pins", () => {
    expect(CHIP_REFS).toHaveLength(MAINBOARD_CHIPS.length + LOGIC_CHIPS.length);
    for (const ref of CHIP_REFS) {
      expect(CHIP_PINS[ref], ref).toHaveLength(2 * CHIPS[ref].shape.pins);
    }
  });

  it("puts every pin on one net, and each pin of a chip on one or on none by name", () => {
    const pins = NETS.flatMap((net) => net.pins);
    expect(pins.filter((pin, index) => pins.indexOf(pin) !== index)).toEqual([]);
    const chipPins = CHIP_REFS.flatMap((ref) =>
      CHIP_PINS[ref].map((_, index) => `${ref}.${String(index + 1)}`),
    );
    expect(chipPins.filter((pin) => netOf(pin) === undefined).sort()).toEqual(
      [...UNCONNECTED].sort(),
    );
  });

  it("joins supply pins to supplies", () => {
    for (const ref of CHIP_REFS) {
      CHIP_PINS[ref].forEach((name, index) => {
        if (name === "GND" || name === "+5V") {
          expect(netOf(`${ref}.${String(index + 1)}`)?.name, ref).toBe(name);
        }
      });
    }
  });

  it("says what every small part with a designator is for, and only parts the board has", () => {
    const drawn = [
      ...PASSIVES.flatMap((part) => (part.ref === undefined ? [] : [part.ref])),
      ...DIODE_ARRAYS.map((_, index) => `DA${String(index + 1)}`),
    ];
    expect(Object.keys(PART_NOTES).sort()).toEqual(drawn.sort());
  });

  it("joins each small part to the circuit its note says", () => {
    for (const [ref, note] of Object.entries(PART_NOTES)) {
      const circuits = NETS.filter((net) => net.pins.some((pin) => splitPin(pin).ref === ref)).map(
        (net) => net.circuit,
      );
      expect(circuits, ref).toContain(note?.circuit);
    }
  });

  it("finds a place for every pin but the modulator's supplies", () => {
    const lost = NETS.flatMap((net) => net.pins).filter((pin) => spotOf(pin) === undefined);
    expect(
      lost.every((pin) => /^P3\.[3-6]$/.test(pin)),
      lost.join(" "),
    ).toBe(true);
  });

  it("puts pin 1 at the bottom left, beside the notch, and the last across from it", () => {
    const { shape } = CHIPS.U6;
    const first = spotOf("U6.1");
    const last = spotOf("U6.40");
    expect(first?.x).toBe(last?.x);
    expect(first?.y).toBeGreaterThan(shape.y + shape.height);
    expect(last?.y).toBeLessThan(shape.y);
    // As the photograph shows: R4 and R3 stand under pins 1 and 2.
    const [r4, r3] = [placeSpot("R4"), placeSpot("R3")];
    expect(Math.abs((r4?.x ?? 0) - (first?.x ?? 0))).toBeLessThan(6);
    expect(Math.abs((r3?.x ?? 0) - (spotOf("U6.2")?.x ?? 0))).toBeLessThan(6);
  });

  it("describes a pin and what it is joined to", () => {
    expect(pinName("U6.1")).toBe("AD1");
    expect(joinedTo("U6.1")).toEqual(["R4.2", "R7.1"]);
    expect(describePin("U5.2")).toBe("PPU pin 2 (D0)");
    expect(describePin("P1.49")).toBe("cartridge pin 49 (CPU D0)");
    expect(describePin("R4.2")).toBe("R4");
    // R16's footprint is empty, so /NMI is not joined to it.
    expect(joinedTo("U6.33")).not.toContain("R16.2");
  });

  it("has the cartridge connector's pins where the connector says they are", () => {
    const named = NETS.flatMap((net) =>
      net.pins.filter((pin) => pin.startsWith("P1.")).map((pin) => [net.name, describePin(pin)]),
    );
    expect(named).toHaveLength(72);
    for (const [name = "", pin = ""] of named) {
      expect(pin).toContain(`(${name})`);
    }
  });
});

describe("the signals", () => {
  it("stop only at places the board has", () => {
    for (const place of SIGNALS.flatMap((signal) => signal.stops.flatMap((stop) => stop.places))) {
      expect(placeSpot(place), place).toBeDefined();
      if (!place.includes(".")) {
        expect(boxOf(place), place).toBeDefined();
      }
    }
  });

  it("reach each stop from one before it, along a connection", () => {
    for (const signal of SIGNALS) {
      signal.stops.forEach((stop, index) => {
        if (index > 0) {
          const before = signal.stops.slice(0, index).flatMap((each) => each.places);
          expect(linksBetween(before, stop.places), `${signal.name}: ${stop.title}`).not.toEqual(
            [],
          );
        }
      });
    }
  });
});
