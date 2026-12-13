import { beforeAll, describe, expect, it } from "vitest";
import { build } from "../assembler/toolchain";
import type { EmulatorModule } from "../emulator";
import { encodeText } from "../project/project";
import { loadTestToolchain } from "../test/cc65";
import { loadTestModule } from "../test/wasm";
import {
  FLAGS,
  FORMS,
  GROUPS,
  INSTRUCTIONS,
  formsOf,
  instructionNamed,
  searchInstructions,
} from "./dictionary";
import type { InstructionEntry } from "./types";

let wasm: EmulatorModule;

beforeAll(async () => {
  wasm = await loadTestModule();
});

/** The entry called `name`. */
function entry(name: string): InstructionEntry {
  const found = instructionNamed(name);
  if (found === undefined) {
    throw new Error(`no entry for ${name}`);
  }
  return found;
}

const names = (entries: readonly InstructionEntry[]) => entries.map(({ name }) => name);

describe("the entries", () => {
  it("explain every instruction the core runs, once each, and no others", () => {
    const official = new Set(
      wasm.opcodes.filter((opcode) => opcode.official).map((opcode) => opcode.mnemonic),
    );
    const all = new Set(wasm.opcodes.map((opcode) => opcode.mnemonic));
    const documented = INSTRUCTIONS.filter(({ group }) => group !== "unofficial");
    expect(names(documented).sort()).toEqual([...official].sort());
    expect(names(INSTRUCTIONS).sort()).toEqual([...all].sort());
  });

  it("belong to the sections shown, in their order", () => {
    const shown = GROUPS.flatMap(({ group }) =>
      INSTRUCTIONS.filter((instruction) => instruction.group === group),
    );
    expect(names(shown)).toEqual(names(INSTRUCTIONS));
  });

  it("name flags by their letters, in the status register's order", () => {
    const letters = FLAGS.map(({ letter }) => letter);
    for (const { name, flags } of INSTRUCTIONS) {
      expect(flags, name).toBe(letters.filter((letter) => flags.includes(letter)).join(""));
    }
  });

  it("have examples that assemble to the instruction they explain", async () => {
    const SLOT = 16;
    const source = [
      '.setcpu "6502X"',
      ".code",
      // Each on its own 16 bytes, where its opcode is found below, with
      // labels of its own, as a branch cannot reach far.
      ...INSTRUCTIONS.flatMap(({ example }, index) => [
        `.scope slot${String(index)}`,
        "loop:",
        "done:",
        "subroutine:",
        `  ${example.code}`,
        `  .res ${String(SLOT)} - (* - loop)`,
        ".endscope",
      ]),
    ].join("\n");
    const config = [
      "MEMORY { ROM: start = $8000, size = $1000, file = %O; }",
      "SEGMENTS { CODE: load = ROM, type = ro; }",
    ].join("\n");
    const result = build(await loadTestToolchain(), {
      name: "examples",
      files: new Map([
        ["examples.s", encodeText(source)],
        ["examples.cfg", encodeText(config)],
      ]),
    });
    expect(result.diagnostics).toEqual([]);
    const { rom } = result;
    expect(
      INSTRUCTIONS.map((_, index) => wasm.opcodes[rom?.[index * SLOT] ?? -1]?.mnemonic),
    ).toEqual(names(INSTRUCTIONS));
  });
});

describe("instructionNamed", () => {
  it("knows a name in capitals or not, and nothing else", () => {
    expect(instructionNamed("lda")?.standsFor).toBe("Load A");
    expect(instructionNamed("LDA")).toBe(instructionNamed("lda"));
    expect(instructionNamed("ppu_update")).toBeUndefined();
  });
});

describe("formsOf", () => {
  const written = (name: string) => formsOf(entry(name), wasm.opcodes).map((form) => form.written);

  it("reads the forms an instruction takes off the core's decode table", () => {
    expect(written("LDX")).toEqual(["#$05", "$05", "$05,y", "$0300", "$0300,y"]);
    expect(written("JMP")).toEqual(["$0300", "($0300)"]);
    expect(written("BNE")).toEqual(["label"]);
    expect(written("LSR")).toEqual(["a", "$05", "$05,x", "$0300", "$0300,x"]);
  });

  it("leaves the undocumented forms of documented instructions out", () => {
    expect(written("NOP")).toEqual([""]);
  });

  it("knows every mode the core has", () => {
    expect(new Set(FORMS.map(({ mode }) => mode))).toEqual(
      new Set(wasm.opcodes.map(({ mode }) => mode)),
    );
  });
});

describe("searchInstructions", () => {
  it("shows everything, in order, until something is typed", () => {
    expect(searchInstructions("")).toEqual(INSTRUCTIONS);
    expect(searchInstructions(" # ")).toEqual(INSTRUCTIONS);
  });

  it("puts an instruction's own name first", () => {
    expect(names(searchInstructions("lda"))[0]).toBe("LDA");
    expect(names(searchInstructions("AND"))[0]).toBe("AND");
  });

  it("finds instructions by what they do", () => {
    expect(names(searchInstructions("load")).slice(0, 3)).toEqual(["LDA", "LDX", "LDY"]);
    expect(names(searchInstructions("divide"))).toContain("LSR");
    expect(names(searchInstructions("multiply"))).toContain("ASL");
    expect(names(searchInstructions("xor"))).toEqual(["EOR"]);
  });

  it("finds other names for the same instruction", () => {
    expect(names(searchInstructions("isb"))).toEqual(["ISC"]);
  });

  it("looks for every word, and only within the section asked for", () => {
    expect(names(searchInstructions("transfer stack"))).toEqual(["TXS", "TSX", "TAS"]);
    expect(names(searchInstructions("transfer stack", "unofficial"))).toEqual(["TAS"]);
    expect(searchInstructions("banana")).toEqual([]);
  });
});
