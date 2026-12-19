import { describe, expect, it } from "vitest";
import { frameOf, idleChips } from "../../test/chips";
import { AccessKind } from "../../trace/events";
import {
  cpuBlocksUsed,
  cpuDie,
  cpuGroups,
  cpuRegisterTable,
  instructionLength,
  usesAlu,
  type CpuBlock,
} from "./cpu";
import { codePlace, type CycleAt } from "./die";

function cycle(kind: number, addr: number, mnemonic?: string, mode = "#imm"): CycleAt {
  return {
    index: 0,
    kind,
    addr,
    data: 0,
    scanline: 0,
    dot: 0,
    rendering: false,
    instruction:
      mnemonic === undefined
        ? undefined
        : {
            before: { pc: 0x8000, a: 1, x: 0, y: 0, s: 0xfd, p: 0x24 },
            opcode: 0x69,
            decoded: { mnemonic, mode, official: true },
          },
  };
}

describe("the CPU's blocks", () => {
  it("knows which instructions use the ALU", () => {
    expect(usesAlu("ADC")).toBe(true);
    expect(usesAlu("CMP")).toBe(true);
    expect(usesAlu("LDA")).toBe(false);
    expect(usesAlu("BNE")).toBe(false);
  });

  it("counts an instruction's bytes from its addressing mode", () => {
    expect(instructionLength("")).toBe(1);
    expect(instructionLength("A")).toBe(1);
    expect(instructionLength("#imm")).toBe(2);
    expect(instructionLength("(zp),Y")).toBe(2);
    expect(instructionLength("rel")).toBe(2);
    expect(instructionLength("abs,X")).toBe(3);
    expect(instructionLength("(abs)")).toBe(3);
  });

  it("lights the units each kind of cycle uses", () => {
    const used = (kind: number, addr: number, mnemonic?: string, mode?: string) =>
      [...cpuBlocksUsed(cycle(kind, addr, mnemonic, mode))].sort();
    expect(used(AccessKind.OpcodeFetch, 0x8000, "ADC")).toEqual([
      "address",
      "alu",
      "data",
      "decode",
      "pc",
    ]);
    expect(used(AccessKind.Write, 0x4014, "STA")).toEqual(["address", "data", "sprite-dma"]);
    expect(used(AccessKind.OamWrite, 0x2004)).toEqual(["sprite-dma"]);
    expect(used(AccessKind.DmcRead, 0xc000)).toEqual(["dmc", "sample-dma"]);
    expect(used(AccessKind.Write, 0x4002, "STA")).toContain("pulse1");
    expect(used(AccessKind.Write, 0x4003, "STA")).toEqual(
      expect.arrayContaining(["pulse1", "length"]),
    );
    expect(used(AccessKind.Write, 0x400e, "STA")).not.toContain("length");
    expect(used(AccessKind.Write, 0x4017, "STA")).toContain("frame-counter");
    expect(used(AccessKind.Read, 0x4015, "LDA")).toContain("length");
    expect(used(AccessKind.Read, 0x4017, "LDA")).toContain("ports");
    expect(used(AccessKind.Read, 0xfffa, "LDA")).toContain("interrupts");
  });

  it("lights the program counter on the cycles that fetch the instruction's bytes", () => {
    expect(cpuBlocksUsed(cycle(AccessKind.Read, 0x8001, "ADC")).has("pc")).toBe(true);
    expect(cpuBlocksUsed(cycle(AccessKind.Read, 0x8002, "ADC")).has("pc")).toBe(false);
    expect(cpuBlocksUsed(cycle(AccessKind.Read, 0x8002, "LDA", "abs")).has("pc")).toBe(true);
    expect(cpuBlocksUsed(cycle(AccessKind.Read, 0x1234, "LDA", "abs")).has("pc")).toBe(false);
  });

  it("glows each APU unit with the frame's writes to it", () => {
    const die = cpuDie({
      snapshot: frameOf([
        { kind: AccessKind.Write, addr: 0x4000, data: 0x30 },
        { kind: AccessKind.Write, addr: 0x4003, data: 0x08 },
      ]),
      cycle: undefined,
      chips: idleChips(),
      opcodes: [],
    });
    const heat = (id: string) => die.blocks.find((block) => block.id === id)?.heat ?? 0;
    expect(heat("pulse1")).toBeGreaterThan(0);
    expect(heat("length")).toBeGreaterThan(0);
    expect(heat("pulse2")).toBe(0);
  });

  it("shows what the instruction changed, and spells out the flags", () => {
    const chips = idleChips();
    const after = { ...chips, cpu: { ...chips.cpu, a: 2, p: 0x25 } };
    const input = {
      snapshot: frameOf([]),
      cycle: cycle(AccessKind.OpcodeFetch, 0x8000, "ADC"),
      chips: after,
      opcodes: [],
    };
    const groups = cpuGroups(input, () => undefined);
    expect(groups.accumulator?.rows[0]?.value).toBe("$01 → $02");
    const flags = groups.flags?.rows[0]?.fields ?? [];
    expect(flags.find((flag) => flag.name === "C")?.meaning).toMatch(/^1 · carry/);
    expect(flags.find((flag) => flag.name === "Z")?.meaning).toMatch(/^0 · zero/);
    const lit = cpuDie(input)
      .blocks.filter((block) => block.lit)
      .map((block) => block.id);
    expect(lit).toEqual(expect.arrayContaining(["accumulator", "flags"]));
    expect(lit).not.toContain("index");
  });

  it("tables the six registers, with what the instruction changed and the flags set", () => {
    const chips = idleChips();
    const cpu = { ...chips.cpu, a: 2, s: 0xfb, pc: 0x8002, p: 0xa5 };
    const before = { pc: 0x8000, a: 1, x: 0, y: 0, s: 0xfb, p: 0x24 };
    const named = (label: string) => () => label;
    const rows = cpuRegisterTable(cpu, before, named("main"), frameOf([]).banks);
    const of = (name: string) => rows.find((row) => row.name === name);
    expect(rows.map((row) => row.name)).toEqual(["A", "X", "Y", "S", "PC", "P"]);
    expect(of("A")?.value).toBe("$01 → $02");
    expect(of("S")?.value).toBe("$FB");
    expect(of("S")?.holds).toContain("$01FB");
    expect(of("PC")?.holds).toBe("the next instruction, in main");
    expect(of("P")).toMatchObject({ value: "$24 → $A5 Nv-bdIzC", holds: "flags set: N I C" });
  });

  it("has the APU's registers with the 6502's, as they are one chip", () => {
    const input = { snapshot: frameOf([]), cycle: undefined, chips: idleChips(), opcodes: [] };
    const groups = cpuGroups(input, () => undefined);
    const addresses = (unit: CpuBlock) => groups[unit]?.rows.map((row) => row.address);
    expect(addresses("pulse1")).toContain("$4000");
    expect(addresses("ports")).toEqual(["$4016", "$4017"]);
    expect(groups.index?.rows.map((row) => row.name)).toEqual(["Y", "X", "S"]);
    expect(groups.alu).toBeUndefined();
  });
});

describe("code places", () => {
  it("finds where a vector's code lives in banked ROM", () => {
    const banks = { prg: [0x4000, 0x2000, 0x1c000, 0x1e000], chr: [] };
    expect(codePlace(0xfffa, banks)).toEqual({ addr: 0xfffa, romOffset: 0x1fffa });
    expect(codePlace(0x8123, banks)).toEqual({ addr: 0x8123, romOffset: 0x4123 });
    expect(codePlace(0x0300, banks)).toEqual({ addr: 0x0300, romOffset: undefined });
  });
});
