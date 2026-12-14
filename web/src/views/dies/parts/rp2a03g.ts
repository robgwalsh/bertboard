/**
 * Every named part of the RP2A03G's die: where it is, in the pixels of
 * Breaking NES's mask of it, and what it is for. The sound channels are in
 * `rp2a03g-sound.ts`.
 *
 * Places are read off Breaking NES's labelled picture of the whole die, and
 * the 6502's from its labelled picture of the 6502, which sits in the
 * 2A03's corner at a little over half the size (`core`). What each does is
 * from the same project's wiki and the NESdev wiki; what feeds what is
 * stated only where they say so.
 *
 * - https://github.com/emu-russia/breaks (Docs/APU/2A03_Topo_Fused_2x.jpg, Topo/6502, BreakingNESWiki)
 * - https://www.nesdev.org/wiki/APU
 * - https://www.nesdev.org/wiki/DMA
 * - https://www.nesdev.org/wiki/CPU
 */

import type { PartNote } from "../chip-plan";
import type { CpuBlock } from "../cpu-floorplan";
import type { Box } from "../die";
import { span } from "../silicon";
import { SOUND_PARTS } from "./rp2a03g-sound";

/** The 6502's mask in the die's: how many of the die's pixels to one of its own, and where its corner lands (as in `scripts/dies/rp2a03g.json`). */
const CORE = { scaleX: 0.54472, scaleY: 0.54547, x: 3261.7, y: 2984.8 } as const;

/** A box in the 6502's own mask, where the 2A03's has it. */
export function core(x0: number, y0: number, x1: number, y1: number): Box {
  const x = (value: number) => CORE.x + CORE.scaleX * value;
  const y = (value: number) => CORE.y + CORE.scaleY * value;
  return span(x(x0), y(y0), x(x1), y(y1));
}

type Note = PartNote<CpuBlock>;

const DMA: readonly Note[] = [
  {
    id: "dma-low",
    label: "address low",
    unit: "sprite-dma",
    boxes: [span(2605, 2760, 2890, 3400)],
    info: {
      name: "Sprite DMA address, low half",
      part: "8-bit counter",
      paragraphs: [
        "Counts through the page from $00 to $FF as its 256 bytes are copied. A write to $4014 sets it to zero.",
      ],
    },
    feeds: ["address-switch"],
  },
  {
    id: "dma-high",
    label: "address high",
    unit: "sprite-dma",
    shows: ["OAMDMA"],
    boxes: [span(2605, 3410, 2890, 3740)],
    info: {
      name: "Sprite DMA address, high half",
      part: "$4014",
      paragraphs: ["Keeps the number the program wrote to $4014: which page of memory to copy."],
    },
    feeds: ["address-switch"],
  },
  {
    id: "dma-control",
    label: "control",
    unit: "sprite-dma",
    boxes: [span(2605, 3750, 2890, 4130)],
    info: {
      name: "DMA control",
      part: "holds the CPU with RDY",
      paragraphs: [
        "Holds the CPU, which can only stop on a cycle that reads, and then reads a byte and writes it to the PPU's $2004 by turns. It gives way whenever the DMC wants the bus.",
      ],
    },
    feeds: ["address-switch", "dma-buffer", "core-inputs"],
  },
  {
    id: "dma-buffer",
    label: "DMA buffer",
    boxes: [span(4671, 2473, 5362, 2685)],
    info: {
      name: "Sprite DMA buffer",
      part: "one byte",
      paragraphs: [
        "Holds the byte sprite DMA has just read until it is written to the PPU on the next cycle. The same circuit drives the chip's R/W pin.",
      ],
    },
  },
  {
    id: "dmc-address",
    label: "address counter",
    unit: "sample-dma",
    boxes: [span(2605, 4300, 2885, 5500)],
    info: {
      name: "Sample address counter",
      part: "15 bits",
      paragraphs: [
        "Where the sample's next byte is. It steps after each fetch, and wraps from $FFFF to $8000, so samples always come from the cartridge.",
      ],
    },
    feeds: ["address-switch"],
  },
  {
    id: "dmc-start",
    label: "start",
    unit: "sample-dma",
    boxes: [span(2500, 4300, 2600, 5430)],
    info: {
      name: "Sample address register",
      part: "$4012",
      paragraphs: ["Keeps where the sample starts, to play it from there again when it loops."],
    },
    feeds: ["dmc-address"],
  },
  {
    id: "address-switch",
    label: "address switch",
    boxes: [span(2895, 4290, 3005, 5600)],
    info: {
      name: "Address bus switch",
      part: "16 switches, one to a line",
      paragraphs: [
        "Decides whose address goes out on A0 to A15: the CPU's as a rule, or sprite DMA's, $2004 for its writes, or the DMC's.",
      ],
    },
  },
];

const GLUE: readonly Note[] = [
  {
    id: "out-latch",
    label: "$4016",
    unit: "ports",
    shows: ["Player 1", "Player 2"],
    boxes: [span(3930, 750, 4110, 1010)],
    info: {
      name: "Controller output latch",
      part: "$4016, bits 0–2",
      paragraphs: [
        "Keeps the three bits last written to $4016 and drives pins OUT0 to OUT2 with them. OUT0 tells the controllers to take a fresh look at their buttons.",
      ],
    },
  },
  {
    id: "apu-clock",
    label: "APU clock",
    boxes: [span(4000, 1190, 4185, 1790)],
    info: {
      name: "APU clock",
      part: "CPU clock ÷ 2",
      paragraphs: [
        "Halves the CPU's clock into the two beats that most of the sound channels run on. The triangle takes some of its timing from the CPU's clock itself.",
      ],
    },
    feeds: ["frame-lfsr"],
  },
  {
    id: "register-select",
    label: "register select",
    boxes: [span(3290, 2560, 3830, 3060)],
    info: {
      name: "Register decoder",
      part: "$4000–$401F",
      paragraphs: [
        "A grid that watches the address bus and wakes the one register the CPU is reading or writing. The APU's registers, the DMA units' and the controller ports' are all inside this chip, so nothing outside needs to look for their addresses.",
      ],
    },
    feeds: ["out-latch", "dma-high", "frame-control"],
  },
  {
    id: "clock-divider",
    label: "÷12",
    boxes: [span(5950, 3010, 6185, 3800)],
    info: {
      name: "Clock divider",
      part: "21.477 MHz ÷ 12",
      paragraphs: [
        "Makes the CPU's 1.79 MHz clock from the console's crystal: a ring of shift register stages that a pattern chases round once every 12 ticks.",
      ],
    },
    feeds: ["m2-driver", "core-inputs"],
  },
  {
    id: "m2-driver",
    label: "M2",
    boxes: [span(5950, 2320, 6070, 2540)],
    info: {
      name: "M2 driver",
      part: "to pin 31",
      paragraphs: [
        "Sends the CPU's beat out to the mainboard and the cartridge, high in the part of each cycle when the address is good.",
      ],
    },
  },
  {
    id: "test-structures",
    label: "test structures",
    boxes: [span(4590, 700, 5810, 2400)],
    info: {
      name: "Test structures",
      part: "no part of the CPU",
      paragraphs: [
        "A ring of probe pads round a few lone transistors. Factories measure such patterns on the wafer, before the chips are cut apart, to check that the batch has come out right. They do no work in the finished chip.",
      ],
    },
  },
];

const CPU_CORE: readonly Note[] = [
  {
    id: "core-inputs",
    label: "core inputs",
    boxes: [span(3395, 3062, 5190, 3165)],
    info: {
      name: "The 6502's input circuits",
      part: "/NMI, /IRQ, RDY, reset and clock",
      paragraphs: [
        "Along this edge the signals that were a 6502's pins come in from the rest of the chip. Its SO input, which sets the overflow flag, is tied high here, so no NES game can use it.",
      ],
    },
    feeds: ["core-interrupt-detect"],
  },
  {
    id: "core-timing",
    label: "cycle counter",
    unit: "decode",
    boxes: [core(120, 400, 395, 870)],
    info: {
      name: "Cycle counter",
      part: "T2 to T5",
      paragraphs: [
        "Which cycle of the instruction this is: a single bit that steps along a shift register. The decoder looks at it together with the opcode.",
      ],
    },
    feeds: ["core-pla"],
  },
  {
    id: "core-pla",
    label: "PLA",
    unit: "decode",
    boxes: [core(400, 480, 4080, 1190)],
    info: {
      name: "Decode PLA",
      part: "130 lines, 21 inputs",
      paragraphs: [
        "A grid of wires with a transistor at some crossings. Each of its 130 lines goes high for one pattern of opcode and cycle, such as “any store, on its second cycle”.",
        "Opcodes nobody planned set off lines meant for several others at once: that is what most of the unofficial instructions are.",
      ],
    },
    feeds: ["core-logic", "core-flags"],
  },
  {
    id: "core-ir",
    label: "IR",
    unit: "decode",
    boxes: [core(4150, 510, 4460, 1180)],
    info: {
      name: "Instruction register",
      part: "IR, 8 bits",
      paragraphs: ["Keeps the opcode for as long as the instruction runs."],
    },
    feeds: ["core-pla"],
  },
  {
    id: "core-predecode",
    label: "predecode",
    unit: "decode",
    boxes: [core(4110, 1270, 4540, 2070)],
    info: {
      name: "Predecode",
      part: "PD",
      paragraphs: [
        "Catches the opcode as it arrives and spots two things early: that the instruction is one byte long, or takes only two cycles. For an interrupt it slips in a BRK, opcode $00, in the opcode's place.",
      ],
    },
    feeds: ["core-ir"],
  },
  {
    id: "core-interrupt-detect",
    label: "detect",
    unit: "interrupts",
    boxes: [core(120, 880, 390, 1690)],
    info: {
      name: "Interrupt detection",
      part: "/NMI's edge, and the interrupt sequence's cycles",
      paragraphs: [
        "Remembers that /NMI has fallen until the CPU gets to it, and counts the last cycles of the sequence that answers an interrupt.",
      ],
    },
    feeds: ["core-vector"],
  },
  {
    id: "core-vector",
    label: "vector",
    unit: "interrupts",
    shows: ["NMI", "Reset", "IRQ/BRK"],
    boxes: [core(680, 1840, 1030, 2460)],
    info: {
      name: "Interrupt vector",
      part: "$FFFA, $FFFC or $FFFE",
      paragraphs: [
        "Puts one of three addresses on the bus, for an NMI, a reset or an IRQ: where the CPU finds the address of the program's handler.",
      ],
    },
  },
  {
    id: "core-sync",
    label: "SYNC",
    boxes: [core(255, 1760, 425, 1985)],
    info: {
      name: "The 6502's SYNC pad",
      part: "joined to nothing",
      paragraphs: [
        "On a 6502 of its own, a wire bonded here said when an opcode was being fetched. Ricoh copied the core with this pad in it, but nothing in the 2A03 is wired to it.",
      ],
    },
  },
  {
    id: "core-logic",
    label: "control logic",
    boxes: [core(440, 1200, 3230, 1755), core(1060, 1755, 3230, 2480)],
    info: {
      name: "Control logic",
      part: "“random logic”",
      paragraphs: [
        "Turns the decoder's lines into orders for the datapath: which register goes on which bus, what the ALU does, whether to read or write. It is laid out gate by gate with no pattern to it, which is why engineers call it random.",
      ],
    },
    feeds: ["core-drivers"],
  },
  {
    id: "core-drivers",
    label: "control lines",
    boxes: [core(590, 2490, 3230, 2890)],
    info: {
      name: "Control line drivers",
      part: "between the logic and the datapath",
      paragraphs: [
        "Wait for the right half of the cycle, then pull each control line across all eight bits of the datapath.",
      ],
    },
  },
  {
    id: "core-flags",
    label: "P",
    unit: "flags",
    shows: ["P"],
    boxes: [core(3250, 1770, 4090, 2490), core(3250, 2490, 3740, 2890)],
    info: {
      name: "Flag registers",
      part: "C, Z, I, D and V",
      paragraphs: [
        "Each flag is a latch of its own beside the logic that sets it, not a register with eight bits in a row. They come together on the data bus only when P is pushed on the stack.",
      ],
    },
    feeds: ["core-branch"],
  },
  {
    id: "core-branch",
    label: "branch",
    boxes: [core(4150, 2400, 4530, 2800)],
    info: {
      name: "Branch logic",
      part: "tests one flag",
      paragraphs: [
        "Picks the flag a branch asks about by three of the opcode's bits and says whether to take it.",
      ],
    },
    feeds: ["core-logic"],
  },
  {
    id: "core-abl",
    label: "ABL",
    unit: "address",
    boxes: [core(590, 2910, 880, 4500)],
    info: {
      name: "Address bus register, low byte",
      part: "ABL",
      paragraphs: ["Holds A0 to A7 steady for the whole cycle."],
    },
    feeds: ["register-select", "address-switch"],
  },
  {
    id: "core-abh",
    label: "ABH",
    unit: "address",
    boxes: [core(620, 4545, 3730, 4740)],
    info: {
      name: "Address bus register, high byte",
      part: "ABH",
      paragraphs: ["Holds A8 to A15 steady for the whole cycle."],
    },
    feeds: ["register-select", "address-switch"],
  },
  {
    id: "core-y",
    label: "Y",
    unit: "index",
    shows: ["Y"],
    boxes: [core(885, 2910, 978, 4500)],
    info: {
      name: "Y register",
      part: "8 bits",
      paragraphs: ["Counts and offsets addresses. Eight copies of one small circuit, a bit each."],
    },
  },
  {
    id: "core-x",
    label: "X",
    unit: "index",
    shows: ["X"],
    boxes: [core(982, 2910, 1065, 4500)],
    info: {
      name: "X register",
      part: "8 bits",
      paragraphs: [
        "Y's twin. The two differ only in which instructions use them; X is also the only way to set the stack pointer.",
      ],
    },
  },
  {
    id: "core-s",
    label: "S",
    unit: "index",
    shows: ["S"],
    boxes: [core(1069, 2910, 1230, 4500)],
    info: {
      name: "Stack pointer",
      part: "S, 8 bits",
      paragraphs: [
        "Points into page 1, $0100 to $01FF, at the next free byte of the stack. It has an extra latch, so it can be read and changed in the same cycle.",
      ],
    },
  },
  {
    id: "core-alu",
    label: "adder",
    unit: "alu",
    boxes: [core(1235, 2910, 1780, 4500)],
    info: {
      name: "Adder and logic",
      part: "inputs AI and BI",
      paragraphs: [
        "Takes two bytes and works out their sum, AND, OR, XOR and a shift right all at once; the control lines pick which one is kept. It adds addresses too, for indexing and branches.",
      ],
    },
    feeds: ["core-add"],
  },
  {
    id: "core-add",
    label: "ADD",
    unit: "alu",
    boxes: [core(1990, 2910, 2110, 4500)],
    info: {
      name: "Adder hold register",
      part: "ADD",
      paragraphs: ["Keeps the ALU's answer for the next cycle, while its inputs change."],
    },
    feeds: ["core-a"],
  },
  {
    id: "core-decimal",
    label: "decimal",
    unit: "alu",
    boxes: [core(1785, 2910, 1985, 4500), core(2115, 2910, 2365, 4500)],
    info: {
      name: "Decimal adjust",
      part: "switched off in the 2A03",
      paragraphs: [
        "The 6502 could add decimal digits, two to a byte, and this corrected the answer. Ricoh left the circuit in and cut the few connections that switch it on, so on the NES the D flag does nothing.",
      ],
    },
    feeds: ["core-a"],
  },
  {
    id: "core-a",
    label: "A",
    unit: "accumulator",
    shows: ["A"],
    boxes: [core(2370, 2910, 2595, 4500)],
    info: {
      name: "Accumulator",
      part: "A, 8 bits",
      paragraphs: ["Where sums and logic leave their answer."],
    },
    feeds: ["core-alu"],
  },
  {
    id: "core-pch",
    label: "PCH",
    unit: "pc",
    shows: ["PC"],
    boxes: [core(2600, 2910, 2955, 4500)],
    info: {
      name: "Program counter, high byte",
      part: "PCH",
      paragraphs: ["The page the program is in. It steps when the low byte carries into it."],
    },
    feeds: ["core-abh"],
  },
  {
    id: "core-pcl",
    label: "PCL",
    unit: "pc",
    shows: ["PC"],
    boxes: [core(2960, 2910, 3280, 4500)],
    info: {
      name: "Program counter, low byte",
      part: "PCL",
      paragraphs: ["Where in the page the next byte of the program is."],
    },
    feeds: ["core-pch", "core-abl"],
  },
  {
    id: "core-dl",
    label: "DL · DOR",
    unit: "data",
    boxes: [core(3420, 2920, 3900, 4530)],
    info: {
      name: "Data latch and data output register",
      part: "DL and DOR",
      paragraphs: ["DL catches the byte a read brings in; DOR holds the byte a write sends out."],
    },
  },
];

/** Every named part of the die. */
export const RP2A03G_PARTS: readonly Note[] = [...SOUND_PARTS, ...DMA, ...GLUE, ...CPU_CORE];
