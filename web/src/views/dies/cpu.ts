/**
 * The 2A03 as the Hardware panel draws it opened: its die
 * (`cpu-floorplan.ts`), with the 6502 core's decoder, registers, ALU,
 * address and data latches and interrupt logic, the two DMA units, the
 * controller ports, and the APU's units, which are on the same die.
 *
 * - https://www.nesdev.org/wiki/CPU
 * - https://www.nesdev.org/wiki/CPU_registers
 * - https://www.nesdev.org/wiki/Status_flags
 * - https://www.nesdev.org/wiki/CPU_interrupts
 * - https://www.nesdev.org/wiki/DMA
 * - https://www.nesdev.org/wiki/APU
 */

import type { ChipState, CpuState, Opcode } from "../../chip-state";
import type { BankWindows, FrameSnapshot } from "../../emulator";
import { AccessKind, flagString, type Place, type Registers } from "../../trace/events";
import { APU_INFO, APU_TITLES, apuBlockOf, apuGroups, apuLines } from "./apu";
import { CPU_BLOCKS, CPU_PLAN, CPU_UNITS, cpuTone, type CpuBlock } from "./cpu-floorplan";
import {
  binary8,
  bit,
  codePlace,
  dollar,
  field,
  heatOf,
  row,
  type CycleAt,
  type Die,
  type DieBlock,
  type RegisterGroup,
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

/** The 6502's registers, unit by unit, as they were before the instruction and are after it. */
function registerGroups(
  cpu: CpuState,
  before: Registers | undefined,
): Record<"index" | "accumulator" | "pc" | "flags", RegisterGroup> {
  return {
    index: {
      title: "Index registers",
      rows: [
        row(undefined, "Y", change(before?.y, cpu.y, 2)),
        row(undefined, "X", change(before?.x, cpu.x, 2)),
        row(
          undefined,
          "S",
          change(before?.s, cpu.s, 2),
          [],
          `the next free byte is ${dollar(0x100 + cpu.s, 4)}`,
        ),
      ],
    },
    accumulator: { title: "Accumulator", rows: [row(undefined, "A", change(before?.a, cpu.a, 2))] },
    pc: {
      title: "Program counter",
      rows: [row(undefined, "PC", change(before?.pc, cpu.pc, 4), [], "the next instruction")],
    },
    flags: {
      title: "Flags",
      rows: [
        row(
          undefined,
          "P",
          `${change(before?.p, cpu.p, 2)} ${binary8(cpu.p)}`,
          FLAGS.map(([letter, meaning], index) =>
            field(String(7 - index), letter, `${bit(cpu.p, 7 - index) ? "1" : "0"} · ${meaning}`),
          ),
        ),
      ],
    },
  };
}

/** One of the 6502's registers in `cpuRegisterTable`: its name, its value and what it holds. */
export interface CpuRegisterRow {
  readonly name: string;
  readonly value: string;
  readonly holds: string;
}

/**
 * The 6502's six registers as a table: each one's value now (as it was
 * `before` the instruction too, where that changed it) and what it holds
 * now, the program counter by its label where `name` knows one.
 */
export function cpuRegisterTable(
  cpu: CpuState,
  before: Registers | undefined,
  name: NamePlace,
  banks: BankWindows,
): readonly CpuRegisterRow[] {
  const label = name(codePlace(cpu.pc, banks));
  const set = FLAGS.filter(
    ([letter], index) => letter !== "-" && letter !== "B" && bit(cpu.p, 7 - index),
  )
    .map(([letter]) => letter)
    .join(" ");
  return [
    { name: "A", value: change(before?.a, cpu.a, 2), holds: `accumulator: ${String(cpu.a)}` },
    { name: "X", value: change(before?.x, cpu.x, 2), holds: `index: ${String(cpu.x)}` },
    { name: "Y", value: change(before?.y, cpu.y, 2), holds: `index: ${String(cpu.y)}` },
    {
      name: "S",
      value: change(before?.s, cpu.s, 2),
      holds: `stack pointer: the next free byte is ${dollar(0x100 + cpu.s, 4)}`,
    },
    {
      name: "PC",
      value: change(before?.pc, cpu.pc, 4),
      holds: label === undefined ? "the next instruction" : `the next instruction, in ${label}`,
    },
    {
      name: "P",
      value: `${change(before?.p, cpu.p, 2)} ${flagString(cpu.p)}`,
      holds: set === "" ? "flags: none set" : `flags set: ${set}`,
    },
  ];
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

/** The registers of the units that hold any. */
export function cpuGroups(
  input: CpuInput,
  name: NamePlace,
): Partial<Record<CpuBlock, RegisterGroup>> {
  const { chips, cycle, snapshot } = input;
  const { cpu, apu, pads } = chips;
  const dmaPage = lastWrite(snapshot, OAM_DMA, cycle?.index ?? snapshot.events.count - 1);
  return {
    ...apuGroups(apu),
    ...registerGroups(cpu, cycle?.instruction?.before),
    interrupts: {
      title: "Vectors",
      rows: [
        row("$FFFA", "NMI", vectorValue(chips.vectors.nmi, name, snapshot.banks)),
        row("$FFFC", "Reset", vectorValue(chips.vectors.reset, name, snapshot.banks)),
        row("$FFFE", "IRQ/BRK", vectorValue(chips.vectors.irq, name, snapshot.banks)),
      ],
    },
    "sprite-dma": {
      title: "Sprite DMA",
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
      ],
    },
    ports: {
      title: "Controller ports",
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
    part: "/NMI, /IRQ and reset",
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
      "A grid of logic as long as the 6502 is wide. It matches the opcode, kept in the instruction register at one end, and the cycle number against 130 patterns, and drives the control lines for that step: which register goes on the internal bus, what the ALU does, whether to read or write.",
      "It lights on each opcode fetch, the first cycle of every instruction.",
    ],
    facts: [{ label: "Opcodes", value: "151 documented, 105 more that do something" }],
  },
  flags: {
    name: "Status flags",
    part: "P, in the random logic",
    paragraphs: [
      "The flags are not in the datapath with the other registers but in the control logic beside it, as each is set by its own rule: N and Z from any result, C and V from the ALU, I by interrupts.",
      "They light when the selected instruction changed one.",
    ],
    facts: [{ label: "Bits", value: "N V - B D I Z C" }],
  },
  address: {
    name: "Address bus registers",
    part: "ABL and ABH",
    paragraphs: [
      "Hold the address the CPU is reading or writing: the low byte at the end of the datapath, the high byte along its side. They lead out to the address bus, where DMA can put its own address in their place.",
      "Every cycle is one read or one write: the 6502 never leaves the bus idle.",
    ],
    facts: [{ label: "Reach", value: "64 KiB, $0000–$FFFF" }],
  },
  index: {
    name: "Index and stack registers",
    part: "Y, X and S, from the bottom up",
    paragraphs: [
      "Y and X count and offset addresses; S points into the stack at $0100–$01FF. Each is a row of eight bits in the datapath, bit 0 at the left.",
      "They light when the selected instruction changed one.",
    ],
    facts: [{ label: "Width", value: "8 bits each" }],
  },
  alu: {
    name: "Arithmetic and logic unit",
    part: "8-bit adder, logic and shifter",
    paragraphs: [
      "Adds with carry, ANDs, ORs, XORs and shifts one bit, then sets the flags from the result. Compares are subtractions that keep only the flags; INC and DEC add or take away one.",
      "Ricoh switched the 6502's decimal mode off in the 2A03 by leaving out five transistors.",
    ],
    facts: [],
  },
  accumulator: {
    name: "Accumulator",
    part: "A, above the ALU",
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
      "Where the next byte of the program is. It steps on every fetch of an instruction's bytes, and branches, jumps, calls and interrupts load it. On the die the low byte sits above the high byte.",
      "It lights on the cycles that fetch the instruction's bytes.",
    ],
    facts: [{ label: "Width", value: "16 bits" }],
  },
  data: {
    name: "Data latches",
    part: "the input data latch and data output register",
    paragraphs: [
      "Hold the byte each cycle moves, at the end of the datapath nearest the data pins: reads land in the input latch, writes leave from the output register.",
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
  ...APU_INFO,
};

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
    ...apuLines(apu),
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
    ...APU_TITLES,
  };
  return {
    width: CPU_PLAN.width,
    height: CPU_PLAN.height,
    blocks: CPU_BLOCKS.map((id) => ({
      id,
      ...CPU_UNITS[id],
      tone: cpuTone(id),
      title: titles[id],
      lines: lines[id],
      lit: used.has(id),
      heat: heatOf(counts.get(id) ?? 0),
      info: INFO[id],
    })),
  };
}
