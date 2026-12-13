/**
 * The signals the Hardware panel follows across the mainboard: each a tour
 * of stops, in the order the signal reaches them, along the netlist's
 * connections (`nes-cpu-07.ts`, which names its sources).
 */

import type { Circuit } from "./nes-cpu-07";

/** One stop: the parts and pins it lights, and what happens there. */
export interface Stop {
  readonly title: string;
  readonly text: string;
  /** Designators (`R4`) and pins (`U6.1`). */
  readonly places: readonly string[];
}

export interface Signal {
  readonly name: string;
  /** The circuit whose colour it is drawn in. */
  readonly circuit: Circuit;
  readonly stops: readonly Stop[];
}

export const SIGNALS: readonly Signal[] = [
  {
    name: "Sound",
    circuit: "sound",
    stops: [
      {
        title: "The CPU plays the notes",
        text: "The sound generator is inside the CPU's chip. The two pulse channels leave on pin 1; the triangle, the noise and the samples on pin 2.",
        places: ["U6.1", "U6.2"],
      },
      {
        title: "Current becomes voltage",
        text: "Each pin gives a current. A 100 Ω resistor from each to ground turns it into a voltage that rises and falls with the sound.",
        places: ["R4", "R3"],
      },
      {
        title: "The mixer",
        text: "The two meet here, each through a resistor of its own. A third, R9, lets in sound from the expansion port.",
        places: ["R7", "R8", "R9"],
      },
      {
        title: "Only the changes",
        text: "Sound is change. This capacitor lets the changes through and holds the steady level back.",
        places: ["C23"],
      },
      {
        title: "The amplifier",
        text: "One inverter of the 74HCU04, a chip made for logic, makes the sound stronger. R6 and C20 lead some of its output back, which keeps it true.",
        places: ["U9.11", "U9.10", "R6", "C20"],
      },
      {
        title: "A last clean-up",
        text: "The coil FC1 and the capacitor C4 keep interference off the sound as it leaves the board.",
        places: ["FC1", "C4"],
      },
      {
        title: "Out to the TV",
        text: "The sound leaves by the AUDIO jack, and with the picture on the RF modulator's TV channel.",
        places: ["P3.2"],
      },
    ],
  },
  {
    name: "Picture",
    circuit: "video",
    stops: [
      {
        title: "The PPU draws",
        text: "The whole picture leaves the PPU on one pin, a dot at a time: the signal's level is the brightness, and a fast ripple on it is the colour.",
        places: ["U5.21"],
      },
      {
        title: "Made stronger",
        text: "The PPU cannot drive a cable by itself. Transistor Q1, fed through R2, copies its signal with more strength behind it.",
        places: ["Q1", "R2"],
      },
      {
        title: "A last clean-up",
        text: "The coil FC2 and the capacitor C5 keep interference off the picture as it leaves the board.",
        places: ["FC2", "C5"],
      },
      {
        title: "Out to the TV",
        text: "The picture leaves by the VIDEO jack, and with the sound on the RF modulator's TV channel.",
        places: ["P3.1"],
      },
    ],
  },
  {
    name: "Clock",
    circuit: "clock",
    stops: [
      {
        title: "The crystal rings",
        text: "A slice of quartz that shivers 21,477,272 times a second. The trimmer TC1, beside C41, tunes it.",
        places: ["X1", "TC1", "C41"],
      },
      {
        title: "Kept ringing",
        text: "Transistor Q2 strengthens the crystal's faint signal and feeds it back, so that it never dies away.",
        places: ["Q2", "R10", "R11"],
      },
      {
        title: "To the PPU",
        text: "Through C45 the clock reaches the PPU, which divides it by 4: one dot of the picture each time.",
        places: ["C45", "U5.18"],
      },
      {
        title: "A second helper",
        text: "Transistor Q3 passes the clock on to everything else, so that nothing weighs on the crystal.",
        places: ["Q3", "R12"],
      },
      {
        title: "To the CPU",
        text: "Through C44 the clock reaches the CPU, which divides it by 12. So the PPU draws exactly three dots in each CPU cycle.",
        places: ["C44", "R13", "U6.29"],
      },
      {
        title: "To the cartridge",
        text: "The cartridge is given the master clock too, on pin 37 of its connector.",
        places: ["P1.37"],
      },
    ],
  },
  {
    name: "Reset",
    circuit: "lockout",
    stops: [
      {
        title: "Power on, or the button",
        text: "As the power comes up, C8 gives a short pulse. The reset button, on the front panel's cable, does the same by hand.",
        places: ["C8", "P6.4"],
      },
      {
        title: "The lockout chip starts over",
        text: "The pulse does not go to the CPU. It restarts the lockout chip, which holds the rest of the console in reset.",
        places: ["U10"],
      },
      {
        title: "It asks the cartridge",
        text: "It restarts the lockout chip in the cartridge too, and the two compare notes over two wires, in step, for as long as the console is on.",
        places: ["P1.70", "P1.34", "P1.35"],
      },
      {
        title: "The console runs",
        text: "While the answers are right, /RST stays high and the CPU and the PPU run. If they are wrong, it goes low and the console starts over.",
        places: ["U6.3", "U5.22"],
      },
      {
        title: "The blinking light",
        text: "The same line, through an inverter of the 74HCU04 and R5, drives the red power light. So a console that keeps resetting blinks.",
        places: ["U9.9", "U9.8", "R5", "P6.5"],
      },
    ],
  },
];
