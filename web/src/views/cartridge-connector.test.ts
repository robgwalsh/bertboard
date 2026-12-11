import { describe, expect, it } from "vitest";
import { COLUMNS, PIN_GROUPS, PINS, ROW, pinsOf, toneOfPin } from "./cartridge-connector";

describe("the cartridge connector", () => {
  it("has 72 pins, numbered in order", () => {
    expect(PINS.map((pin) => pin.number)).toEqual(Array.from({ length: 72 }, (_, i) => i + 1));
  });

  it("puts each bottom-row pin behind the top-row pin 36 below it", () => {
    expect(COLUMNS).toHaveLength(ROW);
    expect(COLUMNS[0]).toEqual({ front: PINS[0], back: PINS[36] });
    // Pin 13 is CPU A0; behind it, pin 49, CPU D0.
    expect([COLUMNS[12]?.front.name, COLUMNS[12]?.back.name]).toEqual(["CPU A0", "CPU D0"]);
    // On the NES, PPU A11 comes before A10.
    expect([PINS[61]?.name, PINS[62]?.name]).toEqual(["PPU A11", "PPU A10"]);
  });

  it("names every pin of each row in runs of one kind of signal", () => {
    for (const row of ["front", "back"] as const) {
      const groups = PIN_GROUPS.filter((group) => group.row === row);
      expect(groups.flatMap((group) => pinsOf(group))).toEqual(
        COLUMNS.map((column) => column[row]),
      );
      for (const group of groups) {
        const tones = new Set(pinsOf(group).map((pin) => toneOfPin(pin.signal)));
        expect(tones.size, group.name).toBe(1);
      }
    }
  });
});
