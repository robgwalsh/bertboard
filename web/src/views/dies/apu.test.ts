import { describe, expect, it } from "vitest";
import { idleChips } from "../../test/chips";
import { apuBlockOf, apuGroups, nearestNote, pitch, pulseHz, triangleHz } from "./apu";

describe("the APU", () => {
  it("turns timer periods into pitches", () => {
    // NESdev's pulse example: a period of 253 ($0FD) plays about 440 Hz.
    expect(pulseHz(0xfd)).toBeCloseTo(440.4, 1);
    expect(nearestNote(pulseHz(0xfd))).toEqual({ name: "A4", cents: 2 });
    // The triangle is an octave below a pulse with the same period.
    expect(triangleHz(0xfd)).toBeCloseTo(pulseHz(0xfd) / 2, 6);
    expect(nearestNote(261.63).name).toBe("C4");
    expect(pitch(30_000)).toMatch(/out of hearing$/);
  });

  it("names the channel each register belongs to", () => {
    expect(apuBlockOf(0x4003)).toBe("pulse1");
    expect(apuBlockOf(0x4004)).toBe("pulse2");
    expect(apuBlockOf(0x400b)).toBe("triangle");
    expect(apuBlockOf(0x400e)).toBe("noise");
    expect(apuBlockOf(0x4011)).toBe("dmc");
    expect(apuBlockOf(0x4015)).toBe("length");
    expect(apuBlockOf(0x4017)).toBe("frame-counter");
    expect(apuBlockOf(0x4016)).toBeUndefined();
  });

  it("rebuilds the bytes last written from what the channel holds", () => {
    const chips = idleChips();
    const pulse = {
      ...chips.apu.pulse[0],
      duty: 2,
      timerPeriod: 0xfd,
      envelope: { constant: true, looping: true, parameter: 15, decay: 0 },
    };
    const groups = apuGroups({
      ...chips.apu,
      pulse: [pulse as (typeof chips.apu.pulse)[number]],
    });
    const control = groups.pulse1.rows[0];
    expect(control?.value).toBe("$BF");
    expect(control?.fields.map((field) => field.meaning)).toContain("50% high");
    expect(groups.pulse1.rows[2]?.fields[0]?.meaning).toMatch(/^440\.4 Hz · A4/);
  });
});
