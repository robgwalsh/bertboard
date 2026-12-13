/**
 * What is soldered to the NES-CPU-07 and what it is wired to: its chips'
 * pins by name, its nets (each the pins one piece of copper joins), and its
 * small parts with their values and what each is for.
 *
 * Nobody has published this board's own schematic. Its values and what is
 * fitted are the photograph's that the drawing is traced from; its
 * connections are those that OpenTendo's schematics of the boards either
 * side of it, the NES-CPU-04 and the NES-CPU-11, agree on. They differ only
 * round the lockout chip's two data lines, where the 11 has protection parts
 * that this board has not (it has the 04's one diode, as the photograph
 * shows), and in diodes the 11 adds at the controller ports. The photograph
 * also shows the CPU's two sound pins running to R4 and R3. Pins are named
 * as the NESdev wiki names them.
 *
 * - https://github.com/Redherring32/OpenTendo
 * - https://www.nesdev.org/wiki/CPU_pinout
 * - https://www.nesdev.org/wiki/PPU_pinout
 * - https://www.nesdev.org/wiki/CIC_lockout_chip_pinout
 * - https://www.nesdev.org/wiki/Expansion_port
 */

import type { Tone } from "../dies/die";

/** A job several parts do together. */
export type Circuit = "clock" | "sound" | "video" | "lockout" | "pads" | "power";

/** A circuit's name, and the colour it is lit in. */
export const CIRCUITS: Readonly<Record<Circuit, { readonly name: string; readonly tone: Tone }>> = {
  clock: { name: "Master clock", tone: "cpu" },
  sound: { name: "Sound", tone: "apu" },
  video: { name: "Picture", tone: "ppu" },
  lockout: { name: "Lockout chip and reset", tone: "nmi" },
  pads: { name: "Controller ports", tone: "pads" },
  power: { name: "Power supply", tone: "glue" },
};

/** Pins that one piece of copper joins, each a part's designator and a pin number, as `U6.1`. */
export interface Net {
  readonly name: string;
  /** What it carries, in plain words. */
  readonly about: string;
  /** The circuit it belongs to, if it belongs to one. */
  readonly circuit: Circuit | undefined;
  readonly pins: readonly string[];
}

/** A small part: what it is worth and what it is for. */
export interface PartNote {
  /** Its value as it is usually written; undefined for a resistor, whose bands say it, and where it is not known. */
  readonly value?: string;
  readonly job: string;
  readonly circuit: Circuit;
}

const range = (prefix: string, from: number, to: number): readonly string[] =>
  Array.from(
    { length: Math.abs(to - from) + 1 },
    (_, index) => `${prefix}${String(from + (to < from ? -index : index))}`,
  );

/** The two 2 KiB RAMs' pins, which are the same part. */
const RAM_PINS = [
  ...range("A", 7, 0),
  ...range("D", 0, 2),
  "GND",
  ...range("D", 3, 7),
  "/CS",
  "A10",
  "/OE",
  "/WE",
  "A9",
  "A8",
  "+5V",
];

/** The two controller buffers' pins. */
const BUFFER_PINS = [
  "/OE1",
  "1A",
  "/1Y",
  "2A",
  "/2Y",
  "3A",
  "/3Y",
  "GND",
  "/4Y",
  "4A",
  "/5Y",
  "5A",
  "/6Y",
  "6A",
  "/OE2",
  "+5V",
];

/** Each chip's pins by name, pin 1 first. */
export const CHIP_PINS = {
  /** Work RAM. */
  U1: RAM_PINS,
  /** The address latch, a 74LS373. */
  U2: [
    "/OE",
    "Q0",
    "D0",
    "D1",
    "Q1",
    "Q2",
    "D2",
    "D3",
    "Q3",
    "GND",
    "LE",
    "Q4",
    "D4",
    "D5",
    "Q5",
    "Q6",
    "D6",
    "D7",
    "Q7",
    "+5V",
  ],
  /** The address decoder, a 74LS139. */
  U3: [
    "/1E",
    "1A0",
    "1A1",
    "/1O0",
    "/1O1",
    "/1O2",
    "/1O3",
    "GND",
    "/2O3",
    "/2O2",
    "/2O1",
    "/2O0",
    "2A1",
    "2A0",
    "/2E",
    "+5V",
  ],
  /** Video RAM. */
  U4: RAM_PINS,
  /** The PPU. */
  U5: [
    "R/W",
    ...range("D", 0, 7),
    ...range("A", 2, 0),
    "/CS",
    ...range("EXT", 0, 3),
    "CLK",
    "/INT",
    "GND",
    "VOUT",
    "/RST",
    "/WR",
    "/RD",
    ...range("A", 13, 8),
    ...range("AD", 7, 0),
    "ALE",
    "+5V",
  ],
  /** The CPU. */
  U6: [
    "AD1",
    "AD2",
    "/RST",
    ...range("A", 0, 15),
    "GND",
    ...range("D", 7, 0),
    "CLK",
    "TST",
    "M2",
    "/IRQ",
    "/NMI",
    "R/W",
    "/OE2",
    "/OE1",
    ...range("OUT", 2, 0),
    "+5V",
  ],
  U7: BUFFER_PINS,
  U8: BUFFER_PINS,
  /** The 74HCU04's six inverters. */
  U9: ["1A", "/1Y", "2A", "/2Y", "3A", "/3Y", "GND", "/4Y", "4A", "/5Y", "5A", "/6Y", "6A", "+5V"],
  /** The lockout chip. */
  U10: [
    "DATA OUT",
    "DATA IN",
    "SEED",
    "LOCK/KEY",
    "NC",
    "CLK",
    "RST",
    "GND",
    "/HOST RST",
    "SLAVE RST",
    "GND",
    "GND",
    "GND",
    "GND",
    "GND",
    "+5V",
  ],
} as const satisfies Readonly<Record<string, readonly string[]>>;

/** A chip on the board, by its designator. */
export type ChipRef = keyof typeof CHIP_PINS;

function net(name: string, about: string, pins: string, circuit?: Circuit): Net {
  return { name, about, circuit, pins: pins.split(" ") };
}

/** The nets of a bus, a line of pins for each bit from 0. */
function bus(
  name: string,
  about: (bit: number) => string,
  lines: readonly string[],
  circuit?: Circuit,
): Net[] {
  return lines.map((pins, bit) => net(`${name}${String(bit)}`, about(bit), pins, circuit));
}

const CRYSTAL_ABOUT = "A leg of the 21.477272 MHz crystal, inside the master clock's oscillator.";

/** Every net on the board, each pin in one at most. */
export const NETS: readonly Net[] = [
  ...bus(
    "CPU D",
    (bit) => `Bit ${String(bit)} of the CPU's data bus: the byte it reads or writes.`,
    [
      "P1.49 P2.32 U1.9 U5.2 U6.28 U7.3 U8.3",
      "P1.48 P2.31 U1.10 U5.3 U6.27 U7.5 U8.5",
      "P1.47 P2.30 U1.11 U5.4 U6.26 U7.9 U8.9",
      "P1.46 P2.29 U1.13 U5.5 U6.25 U7.11 U8.11",
      "P1.45 P2.28 U1.14 U5.6 U6.24 U7.13 U8.13",
      "P1.44 P2.27 U1.15 U5.7 U6.23",
      "P1.43 P2.26 U1.16 U5.8 U6.22",
      "P1.42 P2.25 U1.17 U5.9 U6.21",
    ],
  ),
  ...bus("CPU A", (bit) => `Bit ${String(bit)} of the CPU's address: which byte it wants.`, [
    "P1.13 U1.8 U5.12 U6.4",
    "P1.12 U1.7 U5.11 U6.5",
    "P1.11 U1.6 U5.10 U6.6",
    "P1.10 U1.5 U6.7",
    "P1.9 U1.4 U6.8",
    "P1.8 U1.3 U6.9",
    "P1.7 U1.2 U6.10",
    "P1.6 U1.1 U6.11",
    "P1.5 U1.23 U6.12",
    "P1.4 U1.22 U6.13",
    "P1.3 U1.19 U6.14",
    "P1.2 U6.15",
    "P1.39 U6.16",
    "P1.40 U3.2 U6.17",
    "P1.41 U3.3 U6.18",
    "P2.5 U3.13 U6.19",
  ]),
  net("CPU R/W", "High while the CPU reads, low while it writes.", "P1.14 U1.21 U5.1 U6.34"),
  net(
    "M2",
    "The CPU's beat: high in the part of each cycle when its address is good.",
    "P1.38 U3.14 U6.31",
  ),
  net(
    "/IRQ",
    "The interrupt request, which a mapper on the cartridge can pull low to call the CPU.",
    "P1.15 P2.14 RA1.7 U6.32",
  ),
  net(
    "/NMI",
    "The PPU pulls it low as vertical blank starts, which interrupts the CPU.",
    "P2.4 R16.2 RA1.13 U5.19 U6.33",
  ),
  net(
    "/ROMSEL",
    "Low while the CPU reaches $8000–$FFFF: the cartridge's program ROM answers.",
    "P1.50 U3.9",
  ),
  net("Work RAM /CS", "Low while the CPU reaches $0000–$1FFF: work RAM answers.", "U1.18 U3.4"),
  net(
    "PPU /CS",
    "Low while the CPU reaches $2000–$3FFF: the PPU's registers answer.",
    "U3.5 U5.13",
  ),
  net(
    "Decoder link",
    "Low while the CPU is below $8000: one half of the decoder switches the other on.",
    "U3.1 U3.11",
  ),
  ...bus(
    "PPU D",
    (bit) =>
      `Bit ${String(bit)} of the PPU's bus: first the low byte of an address, which the latch catches, then the data.`,
    [
      "P1.30 U2.8 U4.9 U5.38",
      "P1.31 U2.13 U4.10 U5.37",
      "P1.32 U2.7 U4.11 U5.36",
      "P1.33 U2.14 U4.13 U5.35",
      "P1.69 U2.4 U4.14 U5.34",
      "P1.68 U2.17 U4.15 U5.33",
      "P1.67 U2.3 U4.16 U5.32",
      "P1.66 U2.18 U4.17 U5.31",
    ],
  ),
  ...bus(
    "PPU A",
    (bit) =>
      `Bit ${String(bit)} of the PPU's address${bit < 8 ? ", held by the latch while the data travels" : ""}.`,
    [
      "P1.29 U2.9 U4.8",
      "P1.28 U2.12 U4.7",
      "P1.27 U2.6 U4.6",
      "P1.26 U2.15 U4.5",
      "P1.25 U2.5 U4.4",
      "P1.24 U2.16 U4.3",
      "P1.23 U2.2 U4.2",
      "P1.59 U2.19 U4.1",
      "P1.60 U4.23 U5.30",
      "P1.61 U4.22 U5.29",
      "P1.63 U5.28",
      "P1.62 U5.27",
      "P1.64 U5.26",
      "P1.65 RA2.3 U5.25 U9.5",
    ],
  ),
  net(
    "PPU /A13",
    "The PPU's top address line turned over, which most cartridges use to switch video RAM on.",
    "P1.58 U9.6",
  ),
  net("ALE", "High while the PPU's bus holds an address: the latch takes it.", "U2.11 U5.39"),
  net("PPU /RD", "Low while the PPU reads.", "P1.21 U4.20 U5.24"),
  net("PPU /WR", "Low while the PPU writes.", "P1.56 U4.21 U5.23"),
  net(
    "CIRAM A10",
    "Which of video RAM's two screens is used: the cartridge decides, and with it the mirroring.",
    "P1.22 U4.19",
  ),
  net("CIRAM /CE", "Low while video RAM answers the PPU: the cartridge decides.", "P1.57 U4.18"),
  ...bus(
    "EXP ",
    (line) => `Line ${String(line)} of ten that join the cartridge to the expansion port.`,
    [
      "P1.16 P2.42",
      "P1.17 P2.41",
      "P1.18 P2.40",
      "P1.19 P2.39",
      "P1.20 P2.38",
      "P1.55 P2.10",
      "P1.54 P2.9",
      "P1.53 P2.8",
      "P1.52 P2.7",
      "P1.51 P2.6",
    ],
  ),

  net("Crystal", CRYSTAL_ABOUT, "C41.1 TC1.2 X1.2", "clock"),
  net(
    "Oscillator in",
    "The crystal's signal on its way into transistor Q2.",
    "C41.2 C43.2 Q2.3 R10.1 TC1.1",
    "clock",
  ),
  net(
    "Oscillator out",
    "The master clock as transistor Q2 gives it.",
    "C42.2 C45.1 Q2.2 Q3.3 R10.2 R11.2 X1.1",
    "clock",
  ),
  net("PPU CLK", "The master clock into the PPU, which divides it by 4.", "C45.2 U5.18", "clock"),
  net(
    "SYSTEM CLK",
    "The master clock from transistor Q3, on its way to the CPU and the cartridge.",
    "C44.1 P1.37 Q3.1 R12.1",
    "clock",
  ),
  net(
    "CPU CLK",
    "The master clock into the CPU, which divides it by 12.",
    "C44.2 R13.1 U6.29",
    "clock",
  ),

  net("AD1", "The sound of the two pulse channels.", "R4.2 R7.1 U6.1", "sound"),
  net("AD2", "The sound of the triangle, the noise and the samples.", "R3.2 R8.1 U6.2", "sound"),
  net(
    "Expansion sound in",
    "Sound from the expansion port, to mix with the console's.",
    "P2.3 R9.1",
    "sound",
  ),
  net("Sound mix", "Where the mixer's three resistors meet.", "C23.2 R7.2 R8.2 R9.2", "sound"),
  net(
    "Amplifier in",
    "The mixed sound into the amplifier.",
    "C20.1 C21.2 C23.1 R6.1 U9.11",
    "sound",
  ),
  net(
    "Amplifier out",
    "The amplified sound, which the expansion port gets too.",
    "C20.2 FC1.1 P2.22 R6.2 U9.10",
    "sound",
  ),
  net("AUDIO", "The finished sound, on its way to the AUDIO jack.", "C4.2 FC1.2 P3.2", "sound"),

  net(
    "PPU video",
    "The picture as the PPU makes it: one wire that carries brightness and colour.",
    "Q1.3 U5.21",
    "video",
  ),
  net(
    "Video",
    "The picture from transistor Q1, which the expansion port gets too.",
    "FC2.1 P2.21 Q1.1 R2.2",
    "video",
  ),
  net("VIDEO", "The finished picture, on its way to the VIDEO jack.", "C5.1 FC2.2 P3.1", "video"),

  net(
    "/RST",
    "While it is low, the CPU and the PPU are held in reset.",
    "U10.9 U5.22 U6.3 U9.9",
    "lockout",
  ),
  net(
    "Lockout RST",
    "Starts the lockout chip over: at power-on, and from the reset button.",
    "C17.2 C8.2 P6.4 U10.7",
    "lockout",
  ),
  net(
    "Lockout seed",
    "A pulse at power-on, from which the lockout chip picks how its exchange starts.",
    "C9.2 U10.3",
    "lockout",
  ),
  net(
    "CIC toPak",
    "What the console's lockout chip says to the cartridge's.",
    "P1.34 U10.1",
    "lockout",
  ),
  net(
    "CIC toMB",
    "What the cartridge's lockout chip says to the console's.",
    "C2.1 P1.35 U10.2",
    "lockout",
  ),
  net(
    "CIC +RST",
    "Starts the cartridge's lockout chip, in step with the console's.",
    "P1.70 U10.10",
    "lockout",
  ),
  net(
    "Lockout clock",
    "The 4 MHz clock into the console's lockout chip.",
    "U10.6 U9.12",
    "lockout",
  ),
  net(
    "CIC CLK",
    "The same 4 MHz clock, for the cartridge's lockout chip.",
    "P1.71 P2.24 U9.4",
    "lockout",
  ),
  net("Resonator in", "One end of the 4 MHz resonator.", "C7.2 R1.2 U9.1 X2.3", "lockout"),
  net(
    "Resonator out",
    "The lockout chips' clock, as the first inverter gives it.",
    "C6.2 R1.1 U9.13 U9.2 U9.3 X2.1",
    "lockout",
  ),
  net(
    "Power light drive",
    "The reset line turned over, to drive the power light.",
    "R5.1 U9.8",
    "lockout",
  ),
  net(
    "Power light",
    "To the red power light on the front, which goes out during a reset: that is the blinking.",
    "C18.2 P6.5 R5.2",
    "lockout",
  ),

  net(
    "4016 D0",
    "Controller 1's buttons, one after another.",
    "C35.1 DA1.3 DA2.3 P2.35 P4.4 RA1.9 U7.2",
    "pads",
  ),
  net(
    "4016 D1",
    "A spare input of port $4016, on the expansion port only.",
    "P2.12 RA1.8 U7.4",
    "pads",
  ),
  net(
    "4016 D2",
    "A spare input of port $4016, on the expansion port only.",
    "P2.33 RA1.12 U7.10",
    "pads",
  ),
  net(
    "4016 D3",
    "Port 1's line for other devices: a Zapper's light sensor.",
    "C36.1 DA1.5 DA2.5 P2.13 P4.6 RA1.10 U7.12",
    "pads",
  ),
  net(
    "4016 D4",
    "Port 1's line for other devices: a Zapper's trigger.",
    "C37.1 DA1.6 DA2.6 P2.36 P4.7 RA1.11 U7.14",
    "pads",
  ),
  net(
    "4017 D0",
    "Controller 2's buttons, one after another.",
    "C29.1 DA3.5 DA4.5 P2.19 P5.4 RA1.3 U8.2",
    "pads",
  ),
  net(
    "4017 D1",
    "A spare input of port $4017, on the expansion port only.",
    "P2.20 RA1.2 U8.4",
    "pads",
  ),
  net(
    "4017 D2",
    "A spare input of port $4017, on the expansion port only.",
    "P2.15 RA1.6 U8.10",
    "pads",
  ),
  net(
    "4017 D3",
    "Port 2's line for other devices: a Zapper's light sensor.",
    "C30.1 DA3.6 DA4.6 P2.16 P5.6 RA1.5 U8.12",
    "pads",
  ),
  net(
    "4017 D4",
    "Port 2's line for other devices: a Zapper's trigger.",
    "C31.1 DA3.7 DA4.7 P2.18 P5.7 RA1.4 U8.14",
    "pads",
  ),
  net(
    "OUT0",
    "The strobe, bit 0 of $4016: tells both controllers to note their buttons.",
    "C28.1 C34.1 DA1.2 DA2.2 DA3.3 DA4.3 P2.43 P4.3 P5.3 RA2.2 U6.39",
    "pads",
  ),
  net("OUT1", "Bit 1 of $4016, on the expansion port only.", "P2.44 U6.38", "pads"),
  net("OUT2", "Bit 2 of $4016, on the expansion port only.", "P2.45 U6.37", "pads"),
  net(
    "/OE1",
    "Low while the CPU reads $4016: opens port 1's buffer, and clocks its controller.",
    "C33.1 DA1.1 DA2.1 P2.34 P2.37 P4.2 R15.2 RA2.4 U6.36 U7.1 U7.15",
    "pads",
  ),
  net(
    "/OE2",
    "Low while the CPU reads $4017: opens port 2's buffer, and clocks its controller.",
    "C27.1 DA3.2 DA4.2 P2.11 P2.17 P5.2 R14.2 RA2.5 U6.35 U8.1 U8.15",
    "pads",
  ),

  net(
    "+9V",
    "The higher supply, after the power switch: for the modulator and the expansion port.",
    "C12.2 C15.2 P2.23 P3.4 P6.2",
    "power",
  ),
  net(
    "Supply to the switch",
    "The supply from the modulator's box, on its way to the power switch.",
    "C11.2 C14.2 P3.5 P6.1",
    "power",
  ),
  net(
    "+5V",
    "The supply: what every chip on the board runs on.",
    "C1.1 C10.2 C16.2 C19.2 C22.2 C25.2 C26.2 C32.2 C38.2 C40.2 C46.2 C8.1 C9.1 DA1.4 DA2.7 DA3.4 DA4.1 P1.36 P2.1 P2.48 P3.3 P4.5 P5.5 P6.3 Q3.2 R11.1 R14.1 R15.1 R16.1 R2.1 RA1.1 RA2.1 U1.24 U10.16 U10.4 U2.20 U3.16 U4.24 U5.40 U6.40 U7.16 U8.16 U9.14",
    "power",
  ),
  net(
    "GND",
    "Ground: what every voltage on the board is measured from, and the way back for every current.",
    "C1.2 C10.1 C11.1 C12.1 C14.1 C15.1 C16.1 C17.1 C18.1 C19.1 C2.2 C21.1 C22.1 C25.1 C26.1 C27.2 C28.2 C29.2 C30.2 C31.2 C32.1 C33.2 C34.2 C35.2 C36.2 C37.2 C38.1 C4.1 C40.1 C42.1 C43.1 C46.1 C5.2 C6.1 C7.1 DA1.7 DA2.4 DA3.1 DA4.4 P1.1 P1.72 P2.2 P2.47 P3.6 P4.1 P5.1 Q1.2 Q2.1 R12.2 R13.2 R3.1 R4.1 U1.12 U1.20 U10.11 U10.12 U10.13 U10.14 U10.15 U10.8 U2.1 U2.10 U3.15 U3.8 U4.12 U5.14 U5.15 U5.16 U5.17 U5.20 U6.20 U6.30 U7.6 U7.8 U8.6 U8.8 U9.7 X2.2",
    "power",
  ),
];

/** The chips' pins that are joined to nothing. */
export const UNCONNECTED: readonly string[] = [
  "U3.6",
  "U3.7",
  "U3.10",
  "U3.12",
  "U7.7",
  "U8.7",
  "U10.5",
];

/** A capacitor across the supply, beside what it keeps steady. */
const steadies = (what: string): PartNote => ({
  value: "0.01 µF",
  job: `Keeps the 5 V supply steady ${what}.`,
  circuit: "power",
});

/** A capacitor that quiets one line to a controller port. */
const quiets = (line: string, port: string): PartNote => ({
  value: "330 pF",
  job: `Soaks up interference that ${port} picks up, on ${line}.`,
  circuit: "pads",
});

/** A resistor the board has room for and does without. */
const leftOff = (value: string, job: string, circuit: Circuit): PartNote => ({
  value,
  job,
  circuit,
});

const PORT_1 = "controller 1's cable";
const PORT_2 = "controller 2's cable";

/** What each small part is for, by its designator. */
export const PART_NOTES: Readonly<Partial<Record<string, PartNote>>> = {
  // The master clock.
  Q2: {
    value: "2SC2021",
    job: "Keeps the crystal ringing: it strengthens the crystal's faint signal and feeds it back.",
    circuit: "clock",
  },
  Q3: {
    value: "2SC2021",
    job: "Passes the master clock on to the CPU and the cartridge, so that they do not weigh on the crystal.",
    circuit: "clock",
  },
  TC1: {
    value: "30 pF",
    job: "Tunes the crystal: turning its screw nudges the master clock until it is exactly right.",
    circuit: "clock",
  },
  C41: { value: "18 pF", job: "Tunes the crystal, beside the trimmer TC1.", circuit: "clock" },
  C42: {
    value: "15 pF",
    job: "Loads the crystal, so that it rings at its own pitch.",
    circuit: "clock",
  },
  C43: {
    value: "51 pF",
    job: "Loads the crystal's other side, at the input of transistor Q2.",
    circuit: "clock",
  },
  C44: {
    value: "220 pF",
    job: "Passes the ticks of the master clock into the CPU.",
    circuit: "clock",
  },
  C45: {
    value: "51 pF",
    job: "Passes the ticks of the master clock into the PPU.",
    circuit: "clock",
  },
  R10: { job: "Holds transistor Q2 ready to keep the crystal ringing.", circuit: "clock" },
  R11: { job: "Feeds transistor Q2, which keeps the crystal ringing.", circuit: "clock" },
  R12: {
    job: "Works with transistor Q3 to pass the master clock on to the CPU and the cartridge.",
    circuit: "clock",
  },
  R13: {
    job: "Joins the CPU's clock pin to ground, so the ticks of the master clock swing about a steady level.",
    circuit: "clock",
  },

  // Sound.
  R4: {
    job: "Turns the current from the CPU's first sound pin into a voltage: the sound of the two pulse channels.",
    circuit: "sound",
  },
  R3: {
    job: "Turns the current from the CPU's second sound pin into a voltage: the sound of the triangle, the noise and the samples.",
    circuit: "sound",
  },
  R7: { job: "Brings the two pulse channels into the sound mixer.", circuit: "sound" },
  R8: {
    job: "Brings the triangle, the noise and the samples into the sound mixer.",
    circuit: "sound",
  },
  R9: {
    job: "Brings sound from the expansion port into the sound mixer.",
    circuit: "sound",
  },
  C23: {
    value: "1 µF",
    job: "Lets the sound's changes through to the amplifier and holds its steady level back.",
    circuit: "sound",
  },
  R6: {
    job: "Sets how loud the sound is: it turns one inverter of the 74HCU04, made for logic, into an amplifier.",
    circuit: "sound",
  },
  C20: {
    value: "220 pF",
    job: "Takes the harshest edge off the sound in the amplifier.",
    circuit: "sound",
  },
  C21: {
    value: "220 pF",
    job: "Keeps interference out of the amplifier's input.",
    circuit: "sound",
  },
  FC1: {
    value: "39 µH",
    job: "Keeps interference off the sound on its way to the AUDIO jack.",
    circuit: "sound",
  },
  C4: {
    value: "0.01 µF",
    job: "With FC1, keeps interference off the sound on its way to the AUDIO jack.",
    circuit: "sound",
  },

  // Video.
  Q1: {
    value: "2SA937",
    job: "Strengthens the PPU's picture signal enough to drive a cable to the TV.",
    circuit: "video",
  },
  R2: {
    job: "Feeds transistor Q1, which strengthens the PPU's picture signal.",
    circuit: "video",
  },
  FC2: {
    job: "Keeps interference off the picture on its way to the VIDEO jack.",
    circuit: "video",
  },
  C5: {
    value: "330 pF",
    job: "With FC2, keeps interference off the picture on its way to the VIDEO jack.",
    circuit: "video",
  },

  // The lockout chip, reset and the power light.
  X2: {
    value: "4 MHz",
    job: "Sets the pace of the two lockout chips, which must run in step.",
    circuit: "lockout",
  },
  R1: { job: "Keeps the lockout chips' 4 MHz clock running.", circuit: "lockout" },
  C8: {
    value: "0.1 µF",
    job: "Resets the console at power-on: it gives the lockout chip a short pulse as the supply comes up.",
    circuit: "lockout",
  },
  C9: {
    value: "2.2 µF",
    job: "Gives the lockout chip a pulse at power-on, from which it picks how its exchange with the cartridge starts.",
    circuit: "lockout",
  },
  C17: {
    value: "0.01 µF",
    job: "Quiets the line from the reset button to the lockout chip.",
    circuit: "lockout",
  },
  C18: { value: "0.01 µF", job: "Quiets the line to the power light.", circuit: "lockout" },
  R5: {
    job: "Keeps the current through the red power light low enough not to burn it out.",
    circuit: "lockout",
  },
  C2: {
    job: "Guards the line on which the lockout chip hears the cartridge: it drains away voltages below ground, with which some unlicensed cartridges stunned the chip.",
    circuit: "lockout",
  },
  C6: leftOff("220 pF", "A capacitor for the 4 MHz resonator.", "lockout"),
  C7: leftOff("220 pF", "A capacitor for the 4 MHz resonator.", "lockout"),

  // The controller ports.
  RA1: {
    value: "12 × 10 kΩ",
    job: "Holds the controller ports' inputs, /IRQ and /NMI high while nothing pulls them low.",
    circuit: "pads",
  },
  RA2: {
    value: "4 × 6.8 kΩ",
    job: "Holds the controllers' strobe, their two read lines and the PPU's top address line high while nothing pulls them low.",
    circuit: "pads",
  },
  DA1: {
    job: "Guards controller port 1 from static: a line that goes over 5 V drains into the supply.",
    circuit: "pads",
  },
  DA2: {
    job: "Guards controller port 1 from static: a line that goes below ground is filled from it.",
    circuit: "pads",
  },
  DA3: {
    job: "Guards controller port 2 from static: a line that goes over 5 V drains into the supply.",
    circuit: "pads",
  },
  DA4: {
    job: "Guards controller port 2 from static: a line that goes below ground is filled from it.",
    circuit: "pads",
  },
  C33: quiets("the line that clocks the controller", PORT_1),
  C34: quiets("the strobe", PORT_1),
  C35: quiets("the line its buttons come back on", PORT_1),
  C36: quiets("the line for a Zapper's light sensor", PORT_1),
  C37: quiets("the line for a Zapper's trigger", PORT_1),
  C27: quiets("the line that clocks the controller", PORT_2),
  C28: quiets("the strobe", PORT_2),
  C29: quiets("the line its buttons come back on", PORT_2),
  C30: quiets("the line for a Zapper's light sensor", PORT_2),
  C31: quiets("the line for a Zapper's trigger", PORT_2),
  R14: leftOff("5.6 kΩ", "A second resistor to hold controller 2's read line high.", "pads"),
  R15: leftOff("5.6 kΩ", "A second resistor to hold controller 1's read line high.", "pads"),
  R16: leftOff("10 kΩ", "A second resistor to hold /NMI high.", "power"),

  // Power.
  C1: {
    value: "100 µF",
    job: "The board's main store of charge: it keeps the 5 V supply steady when the whole board draws more.",
    circuit: "power",
  },
  C46: { ...steadies("beside the address decoder"), value: "0.1 µF" },
  C38: steadies("by controller port 1"),
  C10: steadies("between the address latch and the lockout chip"),
  C16: steadies("where it comes onto the board"),
  C19: steadies("beside the 74HCU04"),
  C22: steadies("beside the work RAM"),
  C25: steadies("beside the address decoder and the CPU"),
  C26: steadies("by controller port 2"),
  C32: steadies("between the CPU and the PPU"),
  C40: steadies("between the two controller buffers"),
  C11: {
    value: "0.01 µF",
    job: "Quiets the supply on its way from the modulator's box to the power switch.",
    circuit: "power",
  },
  C14: {
    value: "0.01 µF",
    job: "Quiets the supply on its way to the power switch, where it leaves the board.",
    circuit: "power",
  },
  C12: {
    value: "0.01 µF",
    job: "Quiets the higher supply, which feeds the modulator.",
    circuit: "power",
  },
  C15: {
    value: "0.01 µF",
    job: "Quiets the higher supply where it comes back from the power switch.",
    circuit: "power",
  },
};

/** What each of the 74HCU04's inverters does, by the pins it runs between. */
export const INVERTER_JOBS: readonly { readonly pins: string; readonly job: string }[] = [
  { pins: "1 → 2", job: "lockout clock's oscillator" },
  { pins: "3 → 4", job: "lockout clock, to the cartridge" },
  { pins: "5 → 6", job: "PPU A13 to /A13" },
  { pins: "9 → 8", job: "reset line, to the power light" },
  { pins: "11 → 10", job: "sound amplifier" },
  { pins: "13 → 12", job: "lockout clock, to the CIC" },
];
