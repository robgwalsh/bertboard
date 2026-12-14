/**
 * The APU, the sound half of the 2A03, which is one chip with the CPU: its
 * five channels, the frame counter and the length counters, on its side
 * of the die (`cpu-floorplan.ts`), each channel's registers decoded, with
 * the pitch its timer makes.
 *
 * - https://www.nesdev.org/wiki/APU
 * - https://www.nesdev.org/wiki/APU_registers
 * - https://www.nesdev.org/wiki/APU_Pulse
 * - https://www.nesdev.org/wiki/APU_Triangle
 * - https://www.nesdev.org/wiki/APU_Noise
 * - https://www.nesdev.org/wiki/APU_DMC
 * - https://www.nesdev.org/wiki/APU_Frame_Counter
 */

import type { ApuState, EnvelopeState, LengthState, PulseState } from "../../chip-state";
import { dollar, field, row, yesNo, type Field, type RegisterGroup } from "./die";
import type { PartInfo } from "../hardware-parts";

export type ApuBlock =
  "pulse1" | "pulse2" | "triangle" | "noise" | "dmc" | "frame-counter" | "length";

/** The NTSC CPU clock, in hertz: the master clock of 21.477272 MHz divided by 12. */
export const CPU_HZ = 21_477_272 / 12;

/** The duty cycles a pulse channel can play, by the duty field. */
export const DUTY_PERCENT = [12.5, 25, 50, 75] as const;

/**
 * The pitch of a pulse wave whose timer has period `period`: the timer
 * counts APU cycles (two CPU cycles each) and the wave has eight steps, so
 * a wave takes 16 × (`period` + 1) CPU cycles.
 */
export function pulseHz(period: number): number {
  return CPU_HZ / (16 * (period + 1));
}

/** The pitch of the triangle wave: 32 steps a wave, a step every `period + 1` CPU cycles. */
export function triangleHz(period: number): number {
  return CPU_HZ / (32 * (period + 1));
}

const NOTE_NAMES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"] as const;

/** The nearest note to `hz` in equal temperament with A4 at 440 Hz, and how many cents off it is. */
export function nearestNote(hz: number): { readonly name: string; readonly cents: number } {
  const midi = 69 + 12 * Math.log2(hz / 440);
  const nearest = Math.round(midi);
  const octave = Math.floor(nearest / 12) - 1;
  const name = `${NOTE_NAMES[((nearest % 12) + 12) % 12] ?? "?"}${String(octave)}`;
  return { name, cents: Math.round((midi - nearest) * 100) };
}

/** A pitch in words: its frequency and the nearest note. */
export function pitch(hz: number): string {
  if (!Number.isFinite(hz) || hz < 20 || hz > 20_000) {
    return `${hz.toFixed(0)} Hz, out of hearing`;
  }
  const { name, cents } = nearestNote(hz);
  const off = cents === 0 ? "" : ` ${cents > 0 ? "+" : "−"}${String(Math.abs(cents))}¢`;
  return `${hz.toFixed(1)} Hz · ${name}${off}`;
}

/** Which block a CPU access of `addr` reaches. */
export function apuBlockOf(addr: number): ApuBlock | undefined {
  if (addr >= 0x4000 && addr <= 0x4003) return "pulse1";
  if (addr >= 0x4004 && addr <= 0x4007) return "pulse2";
  if (addr >= 0x4008 && addr <= 0x400b) return "triangle";
  if (addr >= 0x400c && addr <= 0x400f) return "noise";
  if (addr >= 0x4010 && addr <= 0x4013) return "dmc";
  if (addr === 0x4015) return "length";
  if (addr === 0x4017) return "frame-counter";
  return undefined;
}

function envelopeFields(envelope: EnvelopeState): Field[] {
  return [
    field(
      "5",
      "Loop / halt",
      envelope.looping ? "on: the decay loops and the length counter stops" : "off",
    ),
    field("4", "Constant volume", envelope.constant ? "on" : "off: the decay sets the volume"),
    field(
      "3–0",
      envelope.constant ? "Volume" : "Decay period",
      envelope.constant
        ? `${String(envelope.parameter)} of 15`
        : `${String(envelope.parameter + 1)} quarter frames a step; now at ${String(envelope.decay)}`,
    ),
  ];
}

function lengthNote(length: LengthState): string {
  if (!length.enabled) {
    return "channel off in $4015";
  }
  if (length.count === 0) {
    return "length ran out: silent";
  }
  return `${String(length.count)} half frames left${length.halted ? ", halted" : ""}`;
}

function envelopeByte(duty: number, envelope: EnvelopeState): number {
  return (
    (duty << 6) |
    (envelope.looping ? 0x20 : 0) |
    (envelope.constant ? 0x10 : 0) |
    envelope.parameter
  );
}

function pulseGroup(pulse: PulseState, base: number, number: 1 | 2): RegisterGroup {
  const address = (offset: number) => dollar(base + offset, 4);
  const { sweep, envelope } = pulse;
  const sweepByte =
    (sweep.enabled ? 0x80 : 0) | (sweep.period << 4) | (sweep.negate ? 0x08 : 0) | sweep.shift;
  return {
    title: `Pulse ${String(number)}`,
    rows: [
      row(address(0), "Duty, envelope", dollar(envelopeByte(pulse.duty, envelope), 2), [
        field("7–6", "Duty", `${String(DUTY_PERCENT[pulse.duty] ?? 0)}% high`),
        ...envelopeFields(envelope),
      ]),
      row(address(1), "Sweep", dollar(sweepByte, 2), [
        field("7", "Enabled", yesNo(sweep.enabled)),
        field("6–4", "Period", `every ${String(sweep.period + 1)} half frames`),
        field("3", "Negate", sweep.negate ? "pitch bends up" : "pitch bends down"),
        field("2–0", "Shift", `the period changes by itself ÷ ${String(1 << sweep.shift)}`),
      ]),
      row(
        `${address(2)}/${address(3)}`,
        "Timer",
        dollar(pulse.timerPeriod, 3),
        [field("10–0", "Pitch", pitch(pulseHz(pulse.timerPeriod)))],
        "low 8 bits in the first, high 3 in the second",
      ),
      row(address(3), "Length", String(pulse.length.count), [], lengthNote(pulse.length)),
      row(undefined, "Output", `${String(pulse.output)} of 15`),
    ],
  };
}

/** The register tables of each APU block. */
export function apuGroups(apu: ApuState): Record<ApuBlock, RegisterGroup> {
  const [pulse1, pulse2] = apu.pulse;
  const { triangle, noise, dmc, frameCounter } = apu;
  const noiseRate = CPU_HZ / (2 * (noise.timerPeriod + 1));
  const dmcRate = CPU_HZ / (2 * (dmc.timerPeriod + 1));
  const enables = [pulse1, pulse2, triangle, noise].map(
    (channel) => channel?.length.enabled ?? false,
  );
  return {
    pulse1: pulse1 === undefined ? { title: "Pulse 1", rows: [] } : pulseGroup(pulse1, 0x4000, 1),
    pulse2: pulse2 === undefined ? { title: "Pulse 2", rows: [] } : pulseGroup(pulse2, 0x4004, 2),
    triangle: {
      title: "Triangle",
      rows: [
        row(
          "$4008",
          "Linear counter",
          dollar((triangle.control ? 0x80 : 0) | triangle.linearReload, 2),
          [
            field("7", "Control", triangle.control ? "on: notes hold" : "off"),
            field(
              "6–0",
              "Reload",
              `${String(triangle.linearReload)} quarter frames; now at ${String(triangle.linearCounter)}`,
            ),
          ],
        ),
        row("$400A/$400B", "Timer", dollar(triangle.timerPeriod, 3), [
          field("10–0", "Pitch", pitch(triangleHz(triangle.timerPeriod))),
        ]),
        row("$400B", "Length", String(triangle.length.count), [], lengthNote(triangle.length)),
        row(undefined, "Output", `${String(triangle.output)} of 15`),
      ],
    },
    noise: {
      title: "Noise",
      rows: [
        row(
          "$400C",
          "Envelope",
          dollar(envelopeByte(0, noise.envelope), 2),
          envelopeFields(noise.envelope),
        ),
        row("$400E", "Mode, period", noise.short ? "short" : "long", [
          field("7", "Mode", noise.short ? "short: a 93-step metallic loop" : "long: hiss"),
          field("3–0", "Rate", `${Math.round(noiseRate).toLocaleString("en-US")} shifts a second`),
        ]),
        row(undefined, "Shift register", `%${noise.shift.toString(2).padStart(15, "0")}`),
        row("$400F", "Length", String(noise.length.count), [], lengthNote(noise.length)),
        row(undefined, "Output", `${String(noise.output)} of 15`),
      ],
    },
    dmc: {
      title: "DMC",
      rows: [
        row("$4010", "Flags, rate", `${Math.round(dmcRate).toLocaleString("en-US")} bits/s`, [
          field("7", "IRQ", dmc.irqEnabled ? "on at the end of a sample" : "off"),
          field("6", "Loop", yesNo(dmc.looping)),
        ]),
        row("$4011", "Level", `${String(dmc.level)} of 127`),
        row("$4012", "Sample start", dollar(dmc.sampleAddress, 4)),
        row("$4013", "Sample length", `${String(dmc.sampleLength)} bytes`),
        row(undefined, "Next byte", dollar(dmc.address, 4), [], `${String(dmc.remaining)} left`),
        row(undefined, "Interrupt", dmc.irq ? "raised" : "no"),
      ],
    },
    "frame-counter": {
      title: "Frame counter",
      rows: [
        row("$4017", "Mode", frameCounter.fiveStep ? "5-step" : "4-step", [
          field(
            "7",
            "Sequence",
            frameCounter.fiveStep ? "5 steps, no IRQ" : "4 steps, IRQ at the end",
          ),
          field("6", "IRQ inhibit", yesNo(frameCounter.irqInhibit)),
        ]),
        row(
          undefined,
          "Cycle",
          frameCounter.cycle.toLocaleString("en-US"),
          [],
          "CPU cycles into the sequence",
        ),
        row(undefined, "Interrupt", frameCounter.irq ? "raised" : "no"),
      ],
    },
    length: {
      title: "Length counters and status",
      rows: [
        row(
          "$4015",
          "Enables",
          [
            ...["P1", "P2", "T", "N"].map((name, index) => (enables[index] === true ? name : "·")),
            dmc.remaining > 0 ? "D" : "·",
          ].join(" "),
          ["pulse 1", "pulse 2", "triangle", "noise"]
            .map((name, index) =>
              field(String(index), name, enables[index] === true ? "on" : "off"),
            )
            .concat(field("4", "DMC", dmc.remaining > 0 ? "playing" : "done")),
        ),
      ],
    },
  };
}

/** What a channel is playing, in a few words. */
function waveLine(output: number, length: LengthState): string {
  if (!length.enabled) {
    return "off";
  }
  return output > 0 ? `level ${String(output)}` : "silent now";
}

/** Each unit's tooltip. */
export const APU_INFO: Readonly<Record<ApuBlock, PartInfo>> = {
  pulse1: {
    name: "Pulse channel 1",
    part: "APU, $4000–$4003",
    paragraphs: [
      "A square wave with four duty cycles, a volume envelope, a length counter and a sweep unit that slides the pitch; the sweep is a barrel shifter and an adder, which take up half of it. Most NES melodies are played on the two pulses. On the die it is pulse 2's mirror image.",
    ],
    facts: [{ label: "Range", value: "about 54 Hz to 12 kHz" }],
  },
  pulse2: {
    name: "Pulse channel 2",
    part: "APU, $4004–$4007",
    paragraphs: [
      "The second square wave, the same as the first but for one detail of its sweep: it adds the two's complement when bending up, pulse 1 the one's complement, so their pitches bend a hair apart.",
    ],
    facts: [{ label: "Range", value: "about 54 Hz to 12 kHz" }],
  },
  triangle: {
    name: "Triangle channel",
    part: "APU, $4008–$400B",
    paragraphs: [
      "A 32-step triangle wave with no volume control, usually the bass line. Its linear counter gives finer note lengths than the length counter.",
    ],
    facts: [],
  },
  noise: {
    name: "Noise channel",
    part: "APU, $400C–$400F",
    paragraphs: [
      "Pseudo-random bits from a 15-bit shift register (the LFSR), for drums, wind and explosions. Its timer's period comes from a table of 16 (the lookup); short mode feeds back from another bit for a metallic tone.",
    ],
    facts: [],
  },
  dmc: {
    name: "Delta modulation channel",
    part: "APU, $4010–$4013",
    paragraphs: [
      "Plays 1-bit delta samples from the cartridge, fetched by sample DMA: drums, voices. Its buffer holds the next byte while the shift register plays the last. Its parts are scattered between the triangle, the noise and the DMA units. Writing $4011 sets the level directly, which some games use to play raw samples.",
    ],
    facts: [{ label: "Level", value: "7 bits, 0–127" }],
  },
  "frame-counter": {
    name: "Frame counter",
    part: "APU, $4017",
    paragraphs: [
      "Divides the CPU clock down to about 240 Hz with a shift register (the LFSR) and steps the envelopes, sweeps and length counters. In 4-step mode it can raise an IRQ every frame.",
    ],
    facts: [],
  },
  length: {
    name: "Length counters and status",
    part: "APU, $4015",
    paragraphs: [
      "The four length counters in a stack (from the bottom: noise, triangle, pulse 2, pulse 1), each loaded from a shared table of 32 lengths above them when its channel's last register is written, and counted down twice a frame. $4015 switches channels on and off and reads back which still have length left.",
      "The channels are mixed apart from here, in two DACs: the pulses' and the other three's, each wired to its own pin.",
    ],
    facts: [],
  },
};

/** What a pulse channel plays, in a few words. */
function pulseLines(pulse: PulseState | undefined, registers: string): string[] {
  return pulse === undefined
    ? [registers]
    : [
        registers,
        `${String(DUTY_PERCENT[pulse.duty] ?? 0)}% · ${nearestNote(pulseHz(pulse.timerPeriod)).name}`,
        waveLine(pulse.output, pulse.length),
      ];
}

/** The APU's units: the lines under each one's name. */
export function apuLines(apu: ApuState): Record<ApuBlock, readonly string[]> {
  const [pulse1, pulse2] = apu.pulse;
  const { triangle, noise, dmc } = apu;
  const count = (length: LengthState | undefined) =>
    length === undefined ? "—" : String(length.count);
  return {
    pulse1: pulseLines(pulse1, "$4000–$4003"),
    pulse2: pulseLines(pulse2, "$4004–$4007"),
    "frame-counter": ["$4017", apu.frameCounter.fiveStep ? "5-step" : "4-step"],
    triangle: [
      "$4008–$400B",
      nearestNote(triangleHz(triangle.timerPeriod)).name,
      waveLine(triangle.output, triangle.length),
    ],
    noise: [
      "$400C–$400F",
      noise.short ? "short loop" : "hiss",
      waveLine(noise.output, noise.length),
    ],
    dmc: [
      "$4010–$4013",
      `level ${String(dmc.level)}`,
      dmc.remaining > 0 ? `${String(dmc.remaining)} bytes to go` : "idle",
    ],
    length: [
      "$4015",
      `N ${count(noise.length)} · T ${count(triangle.length)}`,
      `P2 ${count(pulse2?.length)} · P1 ${count(pulse1?.length)}`,
    ],
  };
}

/** The units' names on the die. */
export const APU_TITLES: Readonly<Record<ApuBlock, string>> = {
  pulse1: "Pulse 1",
  pulse2: "Pulse 2",
  "frame-counter": "Frame counter",
  triangle: "Triangle",
  noise: "Noise",
  dmc: "DMC",
  length: "Length counters",
};
