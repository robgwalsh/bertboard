/**
 * The sound half of the RP2A03G's die: every named part of the APU's
 * channels, where it is in the pixels of Breaking NES's mask and what it is
 * for. `rp2a03g.ts` says where the facts and the places are from.
 */

import type { PartNote } from "../chip-plan";
import type { CpuBlock } from "../cpu-floorplan";
import type { Box } from "../die";
import { span } from "../silicon";

type Note = PartNote<CpuBlock>;

/** The places of a pulse channel's parts; the two channels are mirror images. */
interface PulsePlaces {
  readonly envelope: Box;
  readonly volume: Box;
  readonly timer: Box;
  readonly timerControl: Box;
  readonly duty: readonly Box[];
  readonly adder: Box;
  readonly shifter: Box;
  readonly period: Box;
  readonly sweepCounter: Box;
  readonly sweepControl: Box;
  readonly shift: Box;
  readonly output: Box;
  readonly readback: Box;
  readonly length: Box;
}

/** Which of its channel's registers each part of a pulse channel holds or works from. */
const PULSE_REGISTERS = {
  envelope: ["Duty, envelope"],
  volume: ["Duty, envelope"],
  duty: ["Duty, envelope"],
  timer: ["Timer"],
  "timer-control": ["Timer"],
  period: ["Timer"],
  adder: ["Sweep"],
  shifter: ["Sweep"],
  "sweep-counter": ["Sweep"],
  "sweep-control": ["Sweep"],
  shift: ["Sweep"],
  output: ["Output"],
} as const;

function pulseParts(channel: 1 | 2, at: PulsePlaces): readonly Note[] {
  const unit = channel === 1 ? "pulse1" : "pulse2";
  const id = (part: string) => `${unit}-${part}`;
  const register = (offset: number) => `$400${String((channel === 1 ? 0 : 4) + offset)}`;
  const part = (
    name: keyof typeof PULSE_REGISTERS,
    label: string,
    boxes: readonly Box[],
    info: Note["info"],
    feeds: readonly string[],
  ): Note => ({
    id: id(name),
    label,
    unit,
    boxes,
    info,
    feeds,
    shows: PULSE_REGISTERS[name],
  });
  return [
    part(
      "envelope",
      "envelope",
      [at.envelope],
      {
        name: "Envelope",
        part: `${register(0)}, bits 0–5`,
        paragraphs: [
          "Sets how loud the note is. One counter waits out the decay rate, the other steps the volume from 15 down to 0, so a note fades on its own; or the program holds the volume at a level of its choosing.",
        ],
      },
      [id("output")],
    ),
    part(
      "volume",
      "volume",
      [at.volume],
      {
        name: "Volume register",
        part: `${register(0)}, bits 0–5`,
        paragraphs: [
          "Keeps the volume or decay rate the program wrote, and whether the envelope loops or holds.",
        ],
      },
      [id("envelope")],
    ),
    part(
      "timer",
      "timer",
      [at.timer],
      {
        name: "Timer",
        part: "11-bit down counter",
        paragraphs: [
          "Sets the pitch. It counts down from the note's period, and each time it runs out it starts again and moves the duty on by one step: eight of them make one wave.",
        ],
      },
      [id("duty")],
    ),
    part(
      "timer-control",
      "reload",
      [at.timerControl],
      {
        name: "Timer control",
        part: "reload logic",
        paragraphs: ["Reloads the timer from the period register each time it runs out."],
      },
      [id("timer")],
    ),
    part(
      "duty",
      "duty",
      at.duty,
      {
        name: "Duty sequencer",
        part: `${register(0)}, bits 6–7`,
        paragraphs: [
          "Shapes the wave. A 3-bit counter steps through the eight parts of one cycle, and the duty the program chose says for how many of them the output is high: one, two, four or six. Thin waves sound nasal, square ones hollow.",
        ],
      },
      [id("output")],
    ),
    part(
      "adder",
      "sweep adder",
      [at.adder],
      {
        name: "Sweep adder",
        part: "11-bit adder",
        paragraphs: [
          "Adds the shifted period to the period, or takes it away, to slide the pitch.",
          channel === 1
            ? "Here the carry into the adder is wired to one level, so bending up takes away one more than on pulse 2: the two channels slide a hair apart."
            : "Here the carry into the adder follows the direction, so bending up takes away exactly the shifted period; pulse 1 takes away one more.",
        ],
      },
      [id("period")],
    ),
    part(
      "shifter",
      "shifter",
      [at.shifter],
      {
        name: "Barrel shifter",
        part: "shifts by 0 to 7 places at once",
        paragraphs: [
          "Halves the period as many times as the sweep's shift says, all in one go: each crossing of its wires is a switch. The result is how far the pitch moves in one step.",
        ],
      },
      [id("adder")],
    ),
    part(
      "period",
      "period",
      [at.period],
      {
        name: "Period register",
        part: `${register(2)} and ${register(3)}`,
        paragraphs: [
          "Keeps the note's 11-bit period: the program writes it in two halves, and the sweep writes it back changed.",
        ],
      },
      [id("timer"), id("shifter"), id("adder")],
    ),
    part(
      "sweep-counter",
      "sweep counter",
      [at.sweepCounter],
      {
        name: "Sweep counter",
        part: `${register(1)}, bits 4–6`,
        paragraphs: ["Times the steps of a pitch slide, counting the frame counter's half frames."],
      },
      [id("sweep-control")],
    ),
    part(
      "sweep-control",
      "sweep",
      [at.sweepControl],
      {
        name: "Sweep control",
        part: `${register(1)}, bits 3 and 7`,
        paragraphs: [
          "Decides whether to take the next step of a slide. It does not if the sweep is off, the shift is zero, the note has ended, or the new period would be out of range.",
        ],
      },
      [id("period"), id("output")],
    ),
    part(
      "shift",
      "shift",
      [at.shift],
      {
        name: "Sweep shift register",
        part: `${register(1)}, bits 0–2`,
        paragraphs: [
          "Keeps how many places the barrel shifter shifts: the size of a slide's steps.",
        ],
      },
      [id("shifter"), id("sweep-control")],
    ),
    part(
      "output",
      "output",
      [at.output],
      {
        name: "Output gate",
        part: "4 bits to the DAC",
        paragraphs: [
          "Lets the envelope's volume through while the duty is high, and zero otherwise; always zero once the length counter has run out or the sweep has gone out of range.",
        ],
      },
      ["dac-pulse", id("readback")],
    ),
    {
      id: id("readback"),
      label: "readback",
      boxes: [at.readback],
      info: {
        name: `Test readback for pulse ${String(channel)}`,
        part: "$4018",
        paragraphs: [
          "Puts the channel's output on the data bus when $4018 is read, for Ricoh to test the chip with. It works only while the test pin is high, and the mainboard ties that pin low.",
        ],
      },
    },
    {
      id: id("length"),
      label: `pulse ${String(channel)}`,
      unit: "length",
      boxes: [at.length],
      info: {
        name: `Pulse ${String(channel)}'s length counter`,
        part: `loaded by ${register(3)}`,
        paragraphs: [
          "Counts half frames down and silences the channel when it reaches zero, so a note ends by itself.",
        ],
      },
      feeds: [id("output"), id("sweep-control")],
    },
  ];
}

const PULSE_2 = pulseParts(2, {
  envelope: span(880, 740, 1195, 1625),
  volume: span(1200, 740, 1305, 1230),
  timer: span(1310, 740, 1600, 1625),
  timerControl: span(1380, 1880, 1600, 2010),
  duty: [span(1310, 1630, 1600, 1875), span(1180, 1640, 1305, 2035)],
  adder: span(1610, 740, 2005, 1630),
  shifter: span(2010, 740, 2185, 1630),
  period: span(2190, 740, 2305, 1700),
  sweepCounter: span(1610, 1660, 2005, 2035),
  sweepControl: span(2010, 1640, 2185, 2035),
  shift: span(2190, 1710, 2305, 2035),
  output: span(880, 1640, 1170, 2035),
  readback: span(597, 1627, 820, 1963),
  length: span(1430, 4790, 1680, 5600),
});

const PULSE_1 = pulseParts(1, {
  period: span(2395, 740, 2500, 1700),
  shifter: span(2505, 740, 2670, 1630),
  adder: span(2675, 740, 3070, 1630),
  timer: span(3080, 740, 3370, 1625),
  volume: span(3375, 740, 3470, 1230),
  envelope: span(3475, 740, 3800, 1630),
  shift: span(2395, 1710, 2500, 2035),
  sweepControl: span(2505, 1640, 2670, 2035),
  sweepCounter: span(2675, 1660, 3070, 2035),
  duty: [span(3080, 1630, 3370, 1875), span(3375, 1640, 3540, 2035)],
  timerControl: span(3080, 1880, 3370, 2010),
  output: span(3545, 1640, 3830, 2035),
  readback: span(4000, 1800, 4185, 2130),
  length: span(1750, 4790, 1990, 5600),
});

const TRIANGLE: readonly Note[] = [
  {
    id: "triangle-linear",
    label: "linear counter",
    unit: "triangle",
    shows: ["Linear counter"],
    boxes: [span(1140, 2590, 1525, 3210)],
    info: {
      name: "Linear counter",
      part: "$4008, 7 bits",
      paragraphs: [
        "The triangle has no volume, so this ends its notes: a counter that the frame counter steps about 240 times a second, four times in each frame.",
      ],
    },
    feeds: ["triangle-control"],
  },
  {
    id: "triangle-control",
    label: "control",
    unit: "triangle",
    shows: ["Linear counter"],
    boxes: [span(1240, 3215, 1525, 3420)],
    info: {
      name: "Triangle control",
      part: "$4008, bit 7",
      paragraphs: [
        "Reloads the linear counter when a note starts, and lets the wave move on only while both the linear and the length counter have time left.",
      ],
    },
    feeds: ["triangle-steps", "triangle-linear"],
  },
  {
    id: "triangle-timer",
    label: "timer",
    unit: "triangle",
    shows: ["Timer"],
    boxes: [span(1530, 2760, 1900, 3730)],
    info: {
      name: "Timer",
      part: "$400A and $400B, 11-bit down counter",
      paragraphs: [
        "Sets the pitch. It counts every CPU cycle, twice as often as the pulses' timers do.",
      ],
    },
    feeds: ["triangle-steps"],
  },
  {
    id: "triangle-steps",
    label: "steps",
    unit: "triangle",
    shows: ["Output"],
    boxes: [span(830, 3230, 1230, 3630)],
    info: {
      name: "Step counter",
      part: "5-bit counter",
      paragraphs: [
        "Draws the wave itself. Four of its bits are the level, 0 to 15, and the fifth turns them over, so the level climbs and then falls: a triangle, in 32 steps.",
      ],
    },
    feeds: ["dac-others", "triangle-readback"],
  },
  {
    id: "triangle-readback",
    label: "readback",
    boxes: [span(580, 3310, 805, 3660)],
    info: {
      name: "Test readback for the triangle",
      part: "$4019",
      paragraphs: [
        "Puts the triangle's output on the data bus when $4019 is read, for Ricoh's tests. It works only while the test pin is high.",
      ],
    },
  },
];

const NOISE: readonly Note[] = [
  {
    id: "noise-envelope",
    label: "envelope",
    unit: "noise",
    shows: ["Envelope"],
    boxes: [span(840, 3700, 1230, 4335), span(975, 4335, 1230, 4650)],
    info: {
      name: "Envelope",
      part: "$400C",
      paragraphs: [
        "The same circuit as the pulses': a decay rate counter and a volume that steps from 15 to 0, or a volume the program holds. A drum is a burst of noise with a quick decay.",
      ],
    },
    feeds: ["noise-output"],
  },
  {
    id: "noise-output",
    label: "out",
    unit: "noise",
    shows: ["Output"],
    boxes: [span(840, 4340, 970, 4650)],
    info: {
      name: "Output gate",
      part: "4 bits to the DAC",
      paragraphs: [
        "Lets the envelope's volume through or not, as the random bit says, and shuts when the length counter runs out.",
      ],
    },
    feeds: ["dac-others", "noise-readback"],
  },
  {
    id: "noise-lfsr",
    label: "random bits",
    unit: "noise",
    shows: ["Shift register"],
    boxes: [span(1270, 3720, 1505, 4640)],
    info: {
      name: "Random shift register",
      part: "15-bit LFSR, $400E bit 7",
      paragraphs: [
        "Where the noise comes from: 15 bits that shift along one place at a time, the new bit made from two of the old ones. It goes 32,767 steps before it repeats, which sounds like hiss; short mode takes another bit and repeats after 93 at most, which sounds like metal.",
      ],
    },
    feeds: ["noise-output"],
  },
  {
    id: "noise-timer",
    label: "timer",
    unit: "noise",
    shows: ["Mode, period"],
    boxes: [span(1515, 3850, 1735, 4710)],
    info: {
      name: "Timer",
      part: "an 11-bit shift register used as a counter",
      paragraphs: [
        "Sets how fast the random bits come. It is not an ordinary counter but another shift register with feedback: it starts from a value in the table and steps until it reaches a set pattern.",
      ],
    },
    feeds: ["noise-lfsr"],
  },
  {
    id: "noise-table",
    label: "period table",
    unit: "noise",
    shows: ["Mode, period"],
    boxes: [span(1760, 4320, 2060, 4720)],
    info: {
      name: "Period table",
      part: "16 entries",
      paragraphs: [
        "A small ROM. The program picks one of 16 speeds by number, and the table turns the number into the timer's starting value.",
      ],
    },
    feeds: ["noise-timer"],
  },
  {
    id: "noise-rate",
    label: "rate",
    unit: "noise",
    shows: ["Mode, period"],
    boxes: [span(2085, 4330, 2200, 4670)],
    info: {
      name: "Rate register",
      part: "$400E, bits 0–3",
      paragraphs: ["Keeps which of the table's 16 speeds the program chose."],
    },
    feeds: ["noise-table"],
  },
  {
    id: "noise-readback",
    label: "readback",
    boxes: [span(580, 4380, 805, 4740)],
    info: {
      name: "Test readback for the noise",
      part: "$4019",
      paragraphs: [
        "Puts the noise channel's output on the data bus when $4019 is read, for Ricoh's tests. It works only while the test pin is high.",
      ],
    },
  },
];

const DMC: readonly Note[] = [
  {
    id: "dmc-output",
    label: "level",
    unit: "dmc",
    shows: ["Level"],
    boxes: [span(840, 2600, 1120, 3200)],
    info: {
      name: "Output level",
      part: "$4011, 7-bit up and down counter",
      paragraphs: [
        "The sound's level now. Each bit of the sample moves it up or down by two, so a sample is a list of ups and downs and not of levels; or the program writes the level here itself.",
      ],
    },
    feeds: ["dac-others", "dmc-readback"],
  },
  {
    id: "dmc-length",
    label: "bytes left",
    unit: "dmc",
    shows: ["Next byte"],
    boxes: [span(1930, 2760, 2200, 3740)],
    info: {
      name: "Sample length counter",
      part: "12-bit down counter",
      paragraphs: [
        "Counts the sample's bytes down as they are fetched, to know when it has ended.",
      ],
    },
    feeds: ["dmc-control"],
  },
  {
    id: "dmc-length-register",
    label: "length",
    unit: "dmc",
    shows: ["Sample length"],
    boxes: [span(2205, 2760, 2305, 3400)],
    info: {
      name: "Sample length register",
      part: "$4013",
      paragraphs: ["Keeps the sample's length, in steps of 16 bytes, to start it again from."],
    },
    feeds: ["dmc-length"],
  },
  {
    id: "dmc-buffer",
    label: "sample buffer",
    unit: "dmc",
    boxes: [span(2310, 2720, 2595, 3400)],
    info: {
      name: "Sample buffer",
      part: "one byte waiting, one playing",
      paragraphs: [
        "Holds the next byte of the sample while the last is shifted out, a bit at a time. When it empties, sample DMA fetches another.",
      ],
    },
    feeds: ["dmc-output"],
  },
  {
    id: "dmc-control",
    label: "control",
    unit: "dmc",
    shows: ["Flags, rate"],
    boxes: [span(2210, 3410, 2595, 3910)],
    info: {
      name: "Sample control",
      part: "$4010 and $4015",
      paragraphs: [
        "Runs the channel: asks for a byte when the buffer is empty, starts the sample again if it loops, and holds the CPU while a byte is fetched.",
      ],
    },
    feeds: ["dma-control", "dmc-interrupt", "dmc-address"],
  },
  {
    id: "dmc-interrupt",
    label: "interrupt",
    unit: "dmc",
    shows: ["Interrupt"],
    boxes: [span(1740, 3760, 2190, 4010)],
    info: {
      name: "Sample interrupt",
      part: "$4010, bit 7",
      paragraphs: ["Raises the CPU's interrupt when a sample ends, if the program asked for one."],
    },
    feeds: ["frame-control"],
  },
  {
    id: "dmc-bits",
    label: "bits left",
    unit: "dmc",
    boxes: [span(1810, 4050, 2100, 4310)],
    info: {
      name: "Bit counter",
      part: "3 bits",
      paragraphs: ["Counts the eight bits of the byte that is playing."],
    },
    feeds: ["dmc-control"],
  },
  {
    id: "dmc-timer",
    label: "timer",
    unit: "dmc",
    shows: ["Flags, rate"],
    boxes: [span(2290, 3980, 2491, 4610)],
    info: {
      name: "Timer",
      part: "a shift register used as a counter",
      paragraphs: [
        "Sets how fast the sample's bits play, up to about 33,000 a second. Like the noise channel's timer, it is a shift register with feedback.",
      ],
    },
    feeds: ["dmc-control"],
  },
  {
    id: "dmc-table",
    label: "rate table",
    unit: "dmc",
    shows: ["Flags, rate"],
    boxes: [span(2075, 4725, 2430, 5025)],
    info: {
      name: "Rate table",
      part: "16 entries, $4010 bits 0–3",
      paragraphs: [
        "A small ROM that turns the rate the program chose, 0 to 15, into the timer's starting value.",
      ],
    },
    feeds: ["dmc-timer"],
  },
  {
    id: "dmc-readback",
    label: "readback",
    boxes: [span(580, 2620, 805, 3230)],
    info: {
      name: "Test readback for the DMC",
      part: "$401A",
      paragraphs: [
        "Puts the DMC's level on the data bus when $401A is read, for Ricoh's tests. It works only while the test pin is high.",
      ],
    },
  },
];

const LENGTH: readonly Note[] = [
  {
    id: "length-noise",
    label: "noise",
    unit: "length",
    boxes: [span(840, 4790, 1085, 5600)],
    info: {
      name: "The noise channel's length counter",
      part: "loaded by $400F",
      paragraphs: ["Counts half frames down and silences the noise when it reaches zero."],
    },
    feeds: ["noise-output"],
  },
  {
    id: "length-triangle",
    label: "triangle",
    unit: "length",
    boxes: [span(1165, 4790, 1405, 5600)],
    info: {
      name: "The triangle's length counter",
      part: "loaded by $400B",
      paragraphs: ["Counts half frames down and stops the triangle when it reaches zero."],
    },
    feeds: ["triangle-control"],
  },
  {
    id: "length-table",
    label: "length table",
    unit: "length",
    boxes: [span(2095, 5037, 2490, 5605)],
    info: {
      name: "Length table",
      part: "32 entries",
      paragraphs: [
        "A small ROM the four counters share. The program gives a 5-bit number and the table turns it into a length: half of them are musical notes at two tempos, the other half plain counts.",
      ],
    },
    feeds: ["length-noise", "length-triangle", "pulse2-length", "pulse1-length"],
  },
];

const FRAME_COUNTER: readonly Note[] = [
  {
    id: "frame-lfsr",
    label: "counter",
    unit: "frame-counter",
    shows: ["Cycle"],
    boxes: [span(4195, 985, 4500, 1800)],
    info: {
      name: "Frame counter's shift register",
      part: "15-bit LFSR and the patterns it is matched against",
      paragraphs: [
        "Counts the steps of a frame. It is a shift register with feedback, and the grid beside it spots the few patterns that mean a quarter or half of a frame has passed.",
      ],
    },
    feeds: ["frame-control"],
  },
  {
    id: "frame-control",
    label: "$4017",
    unit: "frame-counter",
    shows: ["Mode", "Interrupt"],
    boxes: [span(4195, 1870, 4500, 2305)],
    info: {
      name: "Frame counter control",
      part: "$4017, and $4015 bit 6",
      paragraphs: [
        "Keeps the mode, four steps or five, and the frame interrupt's flag, and joins that interrupt to the DMC's on their way to the CPU.",
      ],
    },
    feeds: ["frame-lfsr", "core-inputs"],
  },
];

const DACS: readonly Note[] = [
  {
    id: "dac-pulse",
    label: "DAC",
    boxes: [span(3054, 500, 3366, 600)],
    info: {
      name: "Pulse DAC",
      part: "to pin 1",
      paragraphs: [
        "Turns the two pulse channels' numbers into one voltage: a row of transistors that each let a little current through. The channels are mixed here, and not quite evenly: two loud notes together are less than twice as loud as one.",
      ],
    },
  },
  {
    id: "dac-others",
    label: "DAC",
    boxes: [span(262, 3104, 480, 3658)],
    info: {
      name: "Triangle, noise and DMC DAC",
      part: "to pin 2",
      paragraphs: [
        "Turns the other three channels' numbers into one voltage, mixing them as it does. A high DMC level turns the triangle and the noise down a little, which some games used as a volume control.",
      ],
    },
  },
];

/** Every named part of the die's sound half. */
export const SOUND_PARTS: readonly Note[] = [
  ...PULSE_2,
  ...PULSE_1,
  ...TRIANGLE,
  ...NOISE,
  ...DMC,
  ...LENGTH,
  ...FRAME_COUNTER,
  ...DACS,
];
