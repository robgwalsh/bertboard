/**
 * The 2A03 as the Hardware panel draws it: its die's floor plan
 * (`cpu-floorplan.ts`), with the 6502 core's decoder, registers, ALU,
 * address and data latches and interrupt logic, the two DMA units, the
 * controller ports, and the APU's units, each of which opens the APU's
 * own view.
 *
 * - https://www.nesdev.org/wiki/CPU
 * - https://www.nesdev.org/wiki/CPU_registers
 * - https://www.nesdev.org/wiki/Status_flags
 * - https://www.nesdev.org/wiki/CPU_interrupts
 * - https://www.nesdev.org/wiki/DMA
 * - https://www.nesdev.org/wiki/APU
 */

import type { ChipState, CpuState, LengthState, Opcode, PulseState } from "../../chip-state";
import type { BankWindows, FrameSnapshot } from "../../emulator";
import { AccessKind, flagString, type Place, type Registers } from "../../trace/events";
import { DUTY_PERCENT, apuBlockOf, nearestNote, pulseHz, triangleHz, waveLine } from "./apu";
import {
  BLOCK_BOXES,
  CPU_BLOCKS,
  CPU_DIE_HEIGHT,
  CPU_DIE_WIDTH,
  isApuUnit,
  type CpuBlock,
} from "./cpu-floorplan";
import {
  binary8,
  bit,
  codePlace,
  dollar,
  field,
  heatOf,
  row,
  yesNo,
  type CycleAt,
  type Die,
  type DieBlock,
  type RegisterGroup,
  type Tone,
} from "./die";

export type { CpuBlock } from "./cpu-floorplan";

/** The instructions that use the ALU: arithmetic, logic, compares, shifts and counting. */
const ALU_MNEMONICS: ReadonlySet<string> = new Set([
  "ADC",
  "SBC",
  "AND",
  "ORA",
  "EOR",
  "BIT",
  "CMP",
  "CPX",
  "CPY",
  "ASL",
  "LSR",
  "ROL",
  "ROR",
  "INC",
  "DEC",
  "INX",
  "INY",
  "DEX",
  "DEY",
  "SLO",
  "RLA",
  "SRE",
  "RRA",
  "DCP",
  "ISC",
  "ANC",
  "ALR",
  "ARR",
  "AXS",
]);

/** Whether `mnemonic` uses the ALU. Branches add to the PC in the address unit instead. */
export function usesAlu(mnemonic: string): boolean {
  return ALU_MNEMONICS.has(mnemonic);
}

/** How many bytes an instruction in addressing mode `mode` takes, its opcode included. */
export function instructionLength(mode: string): number {
  if (mode === "" || mode === "A") {
    return 1;
  }
  return mode.includes("abs") ? 3 : 2;
}

const OAM_DMA = 0x4014;
const CONTROLLER_1 = 0x4016;
const CONTROLLER_2 = 0x4017;
const NMI_VECTOR = 0xfffa;

/** The registers whose writes load a channel's length counter. */
const LENGTH_LOADS: ReadonlySet<number> = new Set([0x4003, 0x4007, 0x400b, 0x400f]);

/** Whether a CPU access of `addr` reaches an APU register. */
export function isApuRegister(addr: number, write: boolean): boolean {
  return (addr >= 0x4000 && addr <= 0x4013) || addr === 0x4015 || (addr === CONTROLLER_2 && write);
}

/** Whether a CPU access of `addr` reaches a controller port. */
function isPort(addr: number, write: boolean): boolean {
  return addr === CONTROLLER_1 || (addr === CONTROLLER_2 && !write);
}

/** The units a bus cycle passes through on its way, whatever instruction made it. */
function busBlocks(addr: number, kind: number): CpuBlock[] {
  switch (kind) {
    case AccessKind.OamHalted:
    case AccessKind.OamRead:
    case AccessKind.OamWrite:
      return ["sprite-dma"];
    case AccessKind.DmcHalted:
    case AccessKind.DmcRead:
      return ["sample-dma", "dmc"];
  }
  const blocks: CpuBlock[] = ["address", "data"];
  if (kind === AccessKind.OpcodeFetch) {
    blocks.push("decode", "pc");
  }
  const write = kind === AccessKind.Write;
  if (addr === OAM_DMA && write) {
    blocks.push("sprite-dma");
  } else if (isPort(addr, write) || (addr === CONTROLLER_1 && write)) {
    blocks.push("ports");
  } else if (isApuRegister(addr, write)) {
    const unit = apuBlockOf(addr);
    if (unit !== undefined) {
      blocks.push(unit);
    }
    if (write && LENGTH_LOADS.has(addr)) {
      blocks.push("length");
    }
  }
  if (addr >= NMI_VECTOR) {
    blocks.push("interrupts");
  }
  return blocks;
}

/** The kinds of cycle a DMA unit makes, or holds the CPU in. */
const DMA_KINDS: ReadonlySet<number> = new Set([
  AccessKind.OamHalted,
  AccessKind.OamRead,
  AccessKind.OamWrite,
  AccessKind.DmcHalted,
  AccessKind.DmcRead,
]);

/** The units a bus cycle used. */
export function cpuBlocksUsed(cycle: CycleAt): Set<CpuBlock> {
  const used = new Set(busBlocks(cycle.addr, cycle.kind));
  if (DMA_KINDS.has(cycle.kind)) {
    return used;
  }
  const { instruction } = cycle;
  if (instruction === undefined) {
    return used;
  }
  const { decoded } = instruction;
  if (instruction.opcode === undefined) {
    used.add("interrupts");
  }
  if (decoded !== undefined) {
    if (usesAlu(decoded.mnemonic)) {
      used.add("alu");
    }
    const offset = (cycle.addr - instruction.before.pc) & 0xffff;
    if (cycle.kind === AccessKind.Read && offset >= 1 && offset < instructionLength(decoded.mode)) {
      used.add("pc");
    }
  }
  return used;
}

/** The register units whose registers differ between `before` and `after`. */
function changedRegisters(before: Registers, after: Registers): CpuBlock[] {
  const changed: CpuBlock[] = [];
  if (before.x !== after.x || before.y !== after.y || before.s !== after.s) {
    changed.push("index");
  }
  if (before.a !== after.a) {
    changed.push("accumulator");
  }
  if (before.p !== after.p) {
    changed.push("flags");
  }
  return changed;
}

/** How often the frame used each unit. */
function cpuHeat(snapshot: FrameSnapshot, opcodes: CpuOpcodes): Map<CpuBlock, number> {
  const counts = new Map<CpuBlock, number>();
  const add = (block: CpuBlock, count = 1) => {
    counts.set(block, (counts.get(block) ?? 0) + count);
  };
  const { events, steps } = snapshot;
  for (let i = 0; i < events.count; i++) {
    const kind = events.kinds[i] ?? AccessKind.Read;
    for (const block of busBlocks(events.addrs[i] ?? 0, kind)) {
      add(block);
    }
    if (kind === AccessKind.OpcodeFetch) {
      const opcode = opcodes[events.data[i] ?? 0];
      if (opcode !== undefined) {
        if (usesAlu(opcode.mnemonic)) {
          add("alu");
        }
        add("pc", instructionLength(opcode.mode) - 1);
      }
    }
  }
  const { a, x, y, s, p } = steps;
  for (let i = 1; i < steps.count; i++) {
    if (x[i] !== x[i - 1] || y[i] !== y[i - 1] || s[i] !== s[i - 1]) {
      add("index");
    }
    if (a[i] !== a[i - 1]) {
      add("accumulator");
    }
    if (p[i] !== p[i - 1]) {
      add("flags");
    }
  }
  return counts;
}

/** The opcode table, by opcode. */
type CpuOpcodes = readonly Opcode[];

/** What the CPU view needs. */
export interface CpuInput {
  readonly snapshot: FrameSnapshot;
  readonly cycle: CycleAt | undefined;
  readonly chips: ChipState;
  readonly opcodes: CpuOpcodes;
}

/** The value as it was before the instruction and as it is after, if it changed. */
function change(before: number | undefined, after: number, digits: number): string {
  return before === undefined || before === after
    ? dollar(after, digits)
    : `${dollar(before, digits)} → ${dollar(after, digits)}`;
}

/** The status flags from bit 7 to bit 0, with B left out as `PHP` pushes it. */
const FLAGS = [
  ["N", "negative: bit 7 of the last result"],
  ["V", "overflow: the last signed sum did not fit"],
  ["-", "always 1"],
  ["B", "not a real flag: set only in a copy pushed by BRK or PHP"],
  ["D", "decimal mode: ignored, the 2A03 has no decimal arithmetic"],
  ["I", "interrupt disable: IRQs wait while set"],
  ["Z", "zero: the last result was 0"],
  ["C", "carry: from the last sum, compare or shift"],
] as const;

/** The CPU's registers, before and after the instruction. */
function registerGroup(cpu: CpuState, before: Registers | undefined): RegisterGroup {
  return {
    title: "Registers",
    summary:
      "The 6502's own registers, as the instruction holding the selected cycle left them; an arrow shows what it changed.",
    rows: [
      row(undefined, "A", change(before?.a, cpu.a, 2), [], "accumulator: sums and logic"),
      row(undefined, "X", change(before?.x, cpu.x, 2), [], "index: counts and offsets"),
      row(undefined, "Y", change(before?.y, cpu.y, 2), [], "index: counts and offsets"),
      row(
        undefined,
        "S",
        change(before?.s, cpu.s, 2),
        [],
        `stack pointer: the next free byte is ${dollar(0x100 + cpu.s, 4)}`,
      ),
      row(
        undefined,
        "PC",
        change(before?.pc, cpu.pc, 4),
        [],
        "program counter: the next instruction",
      ),
      row(
        undefined,
        "P",
        `${change(before?.p, cpu.p, 2)} ${binary8(cpu.p)}`,
        FLAGS.map(([letter, meaning], index) =>
          field(String(7 - index), letter, `${bit(cpu.p, 7 - index) ? "1" : "0"} · ${meaning}`),
        ),
      ),
    ],
  };
}

/** The last value the frame wrote to `addr`, if it wrote one. */
function lastWrite(snapshot: FrameSnapshot, addr: number, until: number): number | undefined {
  const { events } = snapshot;
  for (let i = Math.min(until, events.count - 1); i >= 0; i--) {
    if (events.addrs[i] === addr && events.kinds[i] === AccessKind.Write) {
      return events.data[i];
    }
  }
  return undefined;
}

/** Names a code address, for the vectors. */
export type NamePlace = (place: Place) => string | undefined;

function vectorValue(addr: number, name: NamePlace, banks: BankWindows): string {
  const label = name(codePlace(addr, banks));
  return label === undefined ? dollar(addr, 4) : `${dollar(addr, 4)} (${label})`;
}

/** Who drove a bus cycle of `kind`, and which way the byte went. */
function cycleKindWords(kind: number): string {
  switch (kind) {
    case AccessKind.OpcodeFetch:
      return "the CPU fetching an opcode";
    case AccessKind.Write:
      return "the CPU writing";
    case AccessKind.OamHalted:
    case AccessKind.DmcHalted:
      return "the CPU halted, repeating its read";
    case AccessKind.OamRead:
      return "sprite DMA reading";
    case AccessKind.OamWrite:
      return "sprite DMA writing to OAMDATA";
    case AccessKind.DmcRead:
      return "sample DMA reading for the DMC";
    default:
      return "the CPU reading";
  }
}

/**
 * The register tables of the units that have one. The register units
 * share one table, as the registers are read together; the APU's units
 * open the APU's view instead.
 */
export function cpuGroups(
  input: CpuInput,
  name: NamePlace,
): Partial<Record<CpuBlock, RegisterGroup>> {
  const { chips, cycle, snapshot, opcodes } = input;
  const { cpu, apu, pads } = chips;
  const instruction = cycle?.instruction;
  const opcode = instruction?.opcode;
  const decoded = opcode === undefined ? undefined : opcodes[opcode];
  const dmaPage = lastWrite(snapshot, OAM_DMA, cycle?.index ?? snapshot.events.count - 1);
  const instructionRow =
    decoded === undefined || opcode === undefined
      ? row(
          undefined,
          "Opcode",
          "none",
          [],
          "the selected cycle is part of an interrupt sequence or DMA",
        )
      : row(undefined, "Opcode", dollar(opcode, 2), [
          field("", "Instruction", `${decoded.mnemonic} ${decoded.mode}`.trim()),
          field("", "Bytes", String(instructionLength(decoded.mode))),
          field("", "Documented", yesNo(decoded.official)),
        ]);
  const registers = registerGroup(cpu, instruction?.before);
  return {
    index: registers,
    accumulator: registers,
    pc: registers,
    flags: registers,
    decode: {
      title: "Decode",
      summary:
        "The instruction register holds the opcode; the decode PLA turns it into the steps of its instruction, one per cycle: which register to read, what the ALU does, where the result goes.",
      rows: [instructionRow],
    },
    alu: {
      title: "ALU",
      summary:
        "The arithmetic and logic unit adds, ANDs, ORs, XORs and shifts, and sets the N, V, Z and C flags from the result.",
      rows: [
        row(
          undefined,
          "This instruction",
          decoded === undefined ? "none" : decoded.mnemonic,
          [],
          decoded !== undefined && usesAlu(decoded.mnemonic)
            ? "uses the ALU"
            : "does not use the ALU",
        ),
        row(undefined, "Flags out", binary8(cpu.p & 0xc3), [], "N V · · · · Z C"),
      ],
    },
    address: {
      title: "Address bus",
      summary:
        "Every cycle the CPU drives an address on its 16 address lines: the low half from the left of the 6502, the high half from along its bottom.",
      rows: [
        row(
          undefined,
          "This cycle",
          cycle === undefined ? "none" : dollar(cycle.addr, 4),
          [],
          cycle === undefined ? undefined : cycleKindWords(cycle.kind),
        ),
        row(undefined, "PC", dollar(cpu.pc, 4), [], "the next instruction"),
      ],
    },
    data: {
      title: "Data bus",
      summary:
        "The byte each cycle moves. Reads land in the input data latch and writes leave from the data output register, both beside the data pins on the 6502's right.",
      rows: [
        row(
          undefined,
          "This cycle",
          cycle === undefined ? "none" : dollar(cycle.data, 2),
          [],
          cycle === undefined
            ? undefined
            : `${cycleKindWords(cycle.kind)} at ${dollar(cycle.addr, 4)}`,
        ),
      ],
    },
    interrupts: {
      title: "Interrupts",
      summary:
        "/NMI is an edge the PPU makes at vertical blank; /IRQ is a level the APU or the cartridge holds low. Either pushes PC and P and jumps through a vector.",
      rows: [
        row(undefined, "NMI pending", yesNo(cpu.nmiPending)),
        row(
          undefined,
          "Interrupt due",
          yesNo(cpu.interruptDue),
          [],
          "taken after this instruction",
        ),
        row("$FFFA", "NMI vector", vectorValue(chips.vectors.nmi, name, snapshot.banks)),
        row("$FFFC", "Reset vector", vectorValue(chips.vectors.reset, name, snapshot.banks)),
        row("$FFFE", "IRQ/BRK vector", vectorValue(chips.vectors.irq, name, snapshot.banks)),
      ],
    },
    "sprite-dma": {
      title: "Sprite DMA",
      summary:
        "A write to $4014 makes the 2A03 halt the CPU and copy 256 bytes, the page written times $100 onwards, to the PPU's OAM: 513 or 514 cycles.",
      rows: [
        row(
          "$4014",
          "OAMDMA",
          dmaPage === undefined ? "not written this frame" : dollar(dmaPage, 2),
          [],
          dmaPage === undefined
            ? undefined
            : `copies ${dollar(dmaPage << 8, 4)}–${dollar((dmaPage << 8) | 0xff, 4)}`,
        ),
        row(
          undefined,
          "Waiting to start",
          cpu.spriteDmaPage === undefined ? "no" : `page ${dollar(cpu.spriteDmaPage, 2)}`,
        ),
      ],
    },
    "sample-dma": {
      title: "Sample DMA",
      summary:
        "When the DMC's one-byte buffer empties, the 2A03 halts the CPU for a few cycles and fetches the sample's next byte from the address this counter holds.",
      rows: [
        row(undefined, "Next byte", dollar(apu.dmc.address, 4)),
        row(undefined, "Bytes left", String(apu.dmc.remaining)),
        row(undefined, "Buffer", apu.dmc.bufferFull ? "full" : "empty"),
      ],
    },
    ports: {
      title: "Controller ports",
      summary:
        "Bit 0 of a write to $4016 is the strobe for both controllers; a read of $4016 or $4017 hands over one button in bit 0.",
      rows: pads.map((pad, port) =>
        row(
          port === 0 ? "$4016" : "$4017",
          `Player ${String(port + 1)}`,
          binary8(pad.shift),
          [],
          pad.strobe ? "strobe high: reloading" : "the next button is bit 0",
        ),
      ),
    },
  };
}

/** What a unit is, for its tooltip. */
type Info = DieBlock["info"];

const INFO: Readonly<Record<CpuBlock, Info>> = {
  interrupts: {
    name: "Interrupt logic",
    part: "/NMI, /IRQ and reset, top left of the 6502",
    paragraphs: [
      "Latches beside the 6502's /NMI and /IRQ inputs sample them each cycle. At the end of an instruction a pending interrupt pushes PC and P to the stack and loads the PC from a vector at the top of memory.",
      "The PPU's NMI at vertical blank is how a game knows a frame has been drawn.",
    ],
    facts: [{ label: "Vectors", value: "$FFFA NMI, $FFFC reset, $FFFE IRQ" }],
  },
  decode: {
    name: "Instruction decoder",
    part: "the 6502's decode PLA and instruction register",
    paragraphs: [
      "A grid of logic across the top of the 6502 that matches the opcode in the instruction register, at its right end, and the cycle number against 130 patterns, and drives the control lines for that step: which register goes on the internal bus, what the ALU does, whether to read or write.",
      "It lights on each opcode fetch, the first cycle of every instruction.",
    ],
    facts: [{ label: "Opcodes", value: "151 documented, 105 more that do something" }],
  },
  flags: {
    name: "Status flags",
    part: "P, in the random logic",
    paragraphs: [
      "The flags are not in the datapath with the other registers but in the control logic above it, as each is set by its own rule: N and Z from any result, C and V from the ALU, I by interrupts.",
      "They light when the selected instruction changed one.",
    ],
    facts: [{ label: "Bits", value: "N V - B D I Z C" }],
  },
  address: {
    name: "Address bus, low half",
    part: "ABL and the A0–A7 drivers",
    paragraphs: [
      "The datapath's left end holds the address bus's low byte and drives pins A0–A7, which leave down the 6502's left side; the high byte's drivers run along its bottom to A8–A15.",
      "Every cycle is one read or one write: the 6502 never leaves the bus idle.",
    ],
    facts: [{ label: "Reach", value: "64 KiB, $0000–$FFFF" }],
  },
  index: {
    name: "Index and stack registers",
    part: "Y, X and S, left to right",
    paragraphs: [
      "Y and X count and offset addresses; S points into the stack at $0100–$01FF. Each is a column of eight bits in the datapath, bit 0 at the top.",
      "They light when the selected instruction changed one.",
    ],
    facts: [{ label: "Width", value: "8 bits each" }],
  },
  alu: {
    name: "Arithmetic and logic unit",
    part: "8-bit adder, logic and shifter",
    paragraphs: [
      "Adds with carry, ANDs, ORs, XORs and shifts one bit, then sets the flags from the result. Compares are subtractions that keep only the flags; INC and DEC add or take away one.",
      "Ricoh cut the 6502's decimal mode out of the 2A03 by leaving out five transistors.",
    ],
    facts: [],
  },
  accumulator: {
    name: "Accumulator",
    part: "A, right of the ALU",
    paragraphs: [
      "The register sums and logic work on: one input of the ALU, and where its result goes.",
      "It lights when the selected instruction changed it.",
    ],
    facts: [{ label: "Width", value: "8 bits" }],
  },
  pc: {
    name: "Program counter",
    part: "PCH and PCL",
    paragraphs: [
      "Where the next byte of the program is. It steps on every fetch of an instruction's bytes, and branches, jumps, calls and interrupts load it. On the die the high byte sits left of the low byte.",
      "It lights on the cycles that fetch the instruction's bytes.",
    ],
    facts: [{ label: "Width", value: "16 bits" }],
  },
  data: {
    name: "Data latches",
    part: "the input data latch and data output register",
    paragraphs: [
      "Hold the byte each cycle moves, beside the data pins D0–D7 on the 6502's right edge: reads land in the input latch, writes leave from the output register.",
    ],
    facts: [{ label: "Width", value: "8 bits" }],
  },
  "sprite-dma": {
    name: "Sprite DMA unit",
    part: "Ricoh's, at $4014",
    paragraphs: [
      "Copies a whole page of RAM to the PPU's sprite memory, a byte read and a byte written each pair of cycles, while the CPU waits.",
      "Games do it once a frame, in vertical blank, with the sprite list they built in RAM.",
    ],
    facts: [{ label: "Takes", value: "513 or 514 cycles" }],
  },
  "sample-dma": {
    name: "Sample DMA unit",
    part: "the DMC's address counter, $4012",
    paragraphs: [
      "Counts through the DMC's sample and fetches its next byte whenever the channel's buffer runs dry, halting the CPU for up to four cycles. Beside it sits the switch that gives the address bus to the CPU, sprite DMA or the DMC.",
      "A fetch that lands on a controller read makes the controller shift twice, so the program gets the wrong button.",
    ],
    facts: [{ label: "Halts", value: "1 to 4 cycles a byte" }],
  },
  ports: {
    name: "Controller ports",
    part: "the $4016 output latch",
    paragraphs: [
      "Bit 0 of a $4016 write goes out on OUT0 to both controllers as the strobe; OUT1 and OUT2 go to the expansion port. A read of $4016 or $4017 pulses /JOY1 or /JOY2 and returns that port's data line in bit 0.",
    ],
    facts: [],
  },
  pulse1: {
    name: "Pulse channel 1",
    part: "$4000–$4003",
    paragraphs: [
      "A square wave with four duty cycles, a volume envelope, a length counter and a sweep unit that slides the pitch; the sweep is a barrel shifter and an adder, the wide block in its middle. Open it to see the channel.",
    ],
    facts: [{ label: "Range", value: "about 54 Hz to 12 kHz" }],
  },
  pulse2: {
    name: "Pulse channel 2",
    part: "$4004–$4007",
    paragraphs: [
      "The first pulse channel's twin, laid out as its mirror image. Most NES melodies are played on the two pulses. Open it to see the channel.",
    ],
    facts: [{ label: "Range", value: "about 54 Hz to 12 kHz" }],
  },
  triangle: {
    name: "Triangle channel",
    part: "$4008–$400B",
    paragraphs: [
      "A 32-step triangle wave with no volume control, usually the bass line. Its linear counter gives finer note lengths than the length counter. Open it to see the channel.",
    ],
    facts: [],
  },
  noise: {
    name: "Noise channel",
    part: "$400C–$400F",
    paragraphs: [
      "Pseudo-random bits from a 15-bit shift register, for drums, wind and explosions. Open it to see the channel.",
    ],
    facts: [],
  },
  dmc: {
    name: "Delta modulation channel",
    part: "$4010–$4013",
    paragraphs: [
      "Plays 1-bit delta samples from the cartridge, which sample DMA fetches: drums, voices. Its sample buffer, shift register and counters run down this column. Open it to see the channel.",
    ],
    facts: [{ label: "Level", value: "7 bits, 0–127" }],
  },
  "frame-counter": {
    name: "Frame counter",
    part: "$4017, with the APU's clock",
    paragraphs: [
      "Divides the CPU clock down to about 240 Hz and steps the envelopes, sweeps and length counters. In 4-step mode it can raise an IRQ every frame. Open it to see its registers.",
    ],
    facts: [],
  },
  length: {
    name: "Length counters",
    part: "$4015, and one counter a channel",
    paragraphs: [
      "Four counters side by side (noise, triangle, pulse 2, pulse 1) that silence their channel when they run out, with the table that loads them beside. $4015 switches them on and reports which still run. Open it to see $4015.",
    ],
    facts: [{ label: "Load", value: "from a 32-entry table" }],
  },
};

/** A unit's colour. */
function toneOf(id: CpuBlock): Tone {
  if (id === "ports") {
    return "pads";
  }
  return isApuUnit(id) ? "apu" : "cpu";
}

/** A pulse channel's lines: its registers, duty and note, and what it plays. */
function pulseLines(registers: string, pulse: PulseState | undefined): readonly string[] {
  if (pulse === undefined) {
    return [registers];
  }
  return [
    registers,
    `${String(DUTY_PERCENT[pulse.duty] ?? 0)}% · ${nearestNote(pulseHz(pulse.timerPeriod)).name}`,
    waveLine(pulse.output, pulse.length),
  ];
}

/** A length counter's count, for the line under its unit. */
function lengthCount(length: LengthState | undefined): string {
  return length === undefined ? "—" : String(length.count);
}

/** The CPU as its die's floor plan. */
export function cpuDie(input: CpuInput): Die<CpuBlock> {
  const { chips, cycle, snapshot, opcodes } = input;
  const { cpu, apu } = chips;
  const used = cycle === undefined ? new Set<CpuBlock>() : cpuBlocksUsed(cycle);
  const before = cycle?.instruction?.before;
  if (before !== undefined) {
    for (const block of changedRegisters(before, cpu)) {
      used.add(block);
    }
  }
  const counts = cpuHeat(snapshot, opcodes);
  const instruction = cycle?.instruction;
  const decoded = instruction?.decoded;
  const [pulse1, pulse2] = apu.pulse;
  const lines: Readonly<Record<CpuBlock, readonly string[]>> = {
    interrupts: [cpu.nmiPending ? "NMI pending" : cpu.interruptDue ? "interrupt due" : "quiet"],
    decode: [
      decoded === undefined ? "—" : `${decoded.mnemonic} ${decoded.mode}`.trim(),
      instruction?.opcode === undefined ? "IR —" : `IR ${dollar(instruction.opcode, 2)}`,
    ],
    flags: [`P ${dollar(cpu.p, 2)}`, flagString(cpu.p)],
    address: [cycle === undefined ? "—" : dollar(cycle.addr, 4)],
    index: [`Y ${dollar(cpu.y, 2)}`, `X ${dollar(cpu.x, 2)}`, `S ${dollar(cpu.s, 2)}`],
    alu: [decoded !== undefined && usesAlu(decoded.mnemonic) ? decoded.mnemonic : "idle"],
    accumulator: [dollar(cpu.a, 2)],
    pc: [dollar(cpu.pc, 4)],
    data: [cycle === undefined ? "—" : dollar(cycle.data, 2)],
    "sprite-dma": [
      cpu.spriteDmaPage === undefined ? "$4014" : `page ${dollar(cpu.spriteDmaPage, 2)}`,
    ],
    "sample-dma": [
      apu.dmc.remaining > 0 ? `${String(apu.dmc.remaining)} bytes` : "idle",
      `at ${dollar(apu.dmc.address, 4)}`,
    ],
    ports: ["$4016 · $4017"],
    pulse1: pulseLines("$4000–$4003", pulse1),
    pulse2: pulseLines("$4004–$4007", pulse2),
    triangle: [
      "$4008–$400B",
      nearestNote(triangleHz(apu.triangle.timerPeriod)).name,
      waveLine(apu.triangle.output, apu.triangle.length),
    ],
    noise: [
      "$400C–$400F",
      apu.noise.short ? "short loop" : "hiss",
      waveLine(apu.noise.output, apu.noise.length),
    ],
    dmc: [
      "$4010–$4013",
      `level ${String(apu.dmc.level)}`,
      apu.dmc.remaining > 0 ? "playing" : "idle",
    ],
    "frame-counter": ["$4017", apu.frameCounter.fiveStep ? "5-step" : "4-step"],
    length: [
      "$4015",
      `N ${lengthCount(apu.noise.length)} · T ${lengthCount(apu.triangle.length)} · P2 ${lengthCount(pulse2?.length)} · P1 ${lengthCount(pulse1?.length)}`,
    ],
  };
  const titles: Readonly<Record<CpuBlock, string>> = {
    interrupts: "Interrupts",
    decode: "Decode PLA",
    flags: "Flags",
    address: "Address",
    index: "Y X S",
    alu: "ALU",
    accumulator: "A",
    pc: "PC",
    data: "Data",
    "sprite-dma": "Sprite DMA",
    "sample-dma": "Sample DMA",
    ports: "Controllers",
    pulse1: "Pulse 1 ▸",
    pulse2: "Pulse 2 ▸",
    triangle: "Triangle ▸",
    noise: "Noise ▸",
    dmc: "DMC ▸",
    "frame-counter": "Frame counter ▸",
    length: "Length counters ▸",
  };
  return {
    width: CPU_DIE_WIDTH,
    height: CPU_DIE_HEIGHT,
    blocks: CPU_BLOCKS.map((id) => ({
      id,
      ...BLOCK_BOXES[id],
      tone: toneOf(id),
      title: titles[id],
      lines: lines[id],
      lit: used.has(id),
      heat: heatOf(counts.get(id) ?? 0),
      info: INFO[id],
      opens: isApuUnit(id),
    })),
  };
}
