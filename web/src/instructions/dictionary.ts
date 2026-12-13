/**
 * The Instruction Dictionary: every instruction the CPU runs, explained,
 * and how to find one. Which forms of operand each takes comes from the
 * emulator core's own decode table, so it is not written out here.
 */
import type { Opcode } from "../chip-state";
import { OFFICIAL_INSTRUCTIONS } from "./official";
import type { InstructionEntry, InstructionGroup } from "./types";
import { UNOFFICIAL_INSTRUCTIONS } from "./unofficial";

/** Every entry, the documented ones first. */
export const INSTRUCTIONS: readonly InstructionEntry[] = [
  ...OFFICIAL_INSTRUCTIONS,
  ...UNOFFICIAL_INSTRUCTIONS,
];

/** The dictionary's sections, in the order it shows them. */
export const GROUPS: readonly { readonly group: InstructionGroup; readonly title: string }[] = [
  { group: "load", title: "Load & store" },
  { group: "maths", title: "Maths" },
  { group: "bits", title: "Bits" },
  { group: "compare", title: "Compare" },
  { group: "branch", title: "Branch" },
  { group: "jump", title: "Jump" },
  { group: "stack", title: "Stack" },
  { group: "flags", title: "Flags" },
  { group: "other", title: "Other" },
  { group: "unofficial", title: "Unofficial" },
];

/** One of the CPU's flags: a yes or no about what just happened. */
export interface Flag {
  readonly letter: string;
  readonly name: string;
  /** When it is set. */
  readonly meaning: string;
}

/** The flags, in the order the status register holds them. */
export const FLAGS: readonly Flag[] = [
  { letter: "N", name: "Negative", meaning: "the last result's top bit was 1" },
  { letter: "V", name: "Overflow", meaning: "signed arithmetic went out of range" },
  { letter: "D", name: "Decimal", meaning: "SED was used, which does nothing on the NES" },
  { letter: "I", name: "Interrupt disable", meaning: "IRQ interrupts are being ignored" },
  { letter: "Z", name: "Zero", meaning: "the last result was 0, or a comparison was equal" },
  {
    letter: "C",
    name: "Carry",
    meaning: "a sum went over 255, a subtraction stayed at 0 or above, or a 1 was shifted out",
  },
];

/** A way of writing what an instruction works on: its addressing mode. */
export interface OperandForm {
  /** The core's name for the mode ({@link Opcode.mode}). */
  readonly mode: string;
  /** An operand written that way; empty when there is nothing to write. */
  readonly written: string;
  readonly name: string;
  readonly meaning: string;
}

/** Every form an operand takes, the simplest first. */
export const FORMS: readonly OperandForm[] = [
  { mode: "", written: "", name: "Implied", meaning: "nothing to add: the name says it all" },
  { mode: "A", written: "a", name: "Accumulator", meaning: "A itself" },
  { mode: "#imm", written: "#$05", name: "Immediate", meaning: "the number 5 itself" },
  {
    mode: "zp",
    written: "$05",
    name: "Zero page",
    meaning: "address $05, one of the first 256, which are the quickest to reach",
  },
  { mode: "zp,X", written: "$05,x", name: "Zero page, X", meaning: "address $05 plus X" },
  { mode: "zp,Y", written: "$05,y", name: "Zero page, Y", meaning: "address $05 plus Y" },
  {
    mode: "abs",
    written: "$0300",
    name: "Absolute",
    meaning: "address $0300, or any other in memory",
  },
  {
    mode: "abs,X",
    written: "$0300,x",
    name: "Absolute, X",
    meaning: "address $0300 plus X: item X of a list that starts there",
  },
  {
    mode: "abs,Y",
    written: "$0300,y",
    name: "Absolute, Y",
    meaning: "address $0300 plus Y: item Y of a list that starts there",
  },
  {
    mode: "(abs)",
    written: "($0300)",
    name: "Indirect",
    meaning: "the address that is stored at $0300",
  },
  {
    mode: "(zp,X)",
    written: "($05,x)",
    name: "Indexed indirect",
    meaning: "the address that is stored at $05 plus X",
  },
  {
    mode: "(zp),Y",
    written: "($05),y",
    name: "Indirect indexed",
    meaning: "the address that is stored at $05, plus Y: item Y of the list it points to",
  },
  { mode: "rel", written: "label", name: "Relative", meaning: "a place in the program close by" },
];

const BY_NAME: ReadonlyMap<string, InstructionEntry> = new Map(
  INSTRUCTIONS.map((entry) => [entry.name, entry]),
);

/** The entry for the instruction written `word`, in capitals or not. */
export function instructionNamed(word: string): InstructionEntry | undefined {
  return BY_NAME.get(word.toUpperCase());
}

/**
 * The forms of operand `entry` takes, by the core's decode table. `NOP` and
 * `SBC` have undocumented forms too, which are left out.
 */
export function formsOf(
  entry: InstructionEntry,
  opcodes: readonly Opcode[],
): readonly OperandForm[] {
  const official = entry.group !== "unofficial";
  const modes = new Set(
    opcodes
      .filter((opcode) => opcode.mnemonic === entry.name && opcode.official === official)
      .map((opcode) => opcode.mode),
  );
  return FORMS.filter((form) => modes.has(form.mode));
}

/** The entry's page on the NESdev wiki, at its own heading if it has one. */
export function wikiPage(entry: InstructionEntry): string {
  return entry.group === "unofficial"
    ? "https://www.nesdev.org/wiki/CPU_unofficial_opcodes"
    : `https://www.nesdev.org/wiki/Instruction_reference#${entry.name}`;
}

/** The words of `text`, in lower case. */
function wordsOf(text: string): readonly string[] {
  return text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
}

/** Each entry's words, those that say most about it first. */
const SEARCHED = INSTRUCTIONS.map((entry) => ({
  entry,
  fields: [
    wordsOf([entry.name, ...(entry.aka ?? [])].join(" ")),
    wordsOf(entry.standsFor),
    wordsOf(entry.summary),
    wordsOf(`${entry.detail} ${entry.example.result}`),
  ],
}));

/**
 * The entries of `group` (undefined for all of them) in which every word of
 * `query` begins some word, those whose names and meanings match ahead of
 * those that only mention it. With no words to look for, all of them, in
 * the dictionary's order.
 */
export function searchInstructions(
  query: string,
  group?: InstructionGroup,
): readonly InstructionEntry[] {
  const sought = wordsOf(query);
  return SEARCHED.filter(({ entry }) => group === undefined || entry.group === group)
    .map(({ entry, fields }) => ({
      entry,
      // Which field each word is first found in; -1 if it is in none.
      found: sought.map((word) =>
        fields.findIndex((words) => words.some((each) => each.startsWith(word))),
      ),
    }))
    .filter(({ found }) => !found.includes(-1))
    .map(({ entry, found }) => ({ entry, rank: found.reduce((sum, field) => sum + field, 0) }))
    .sort((one, other) => one.rank - other.rank)
    .map(({ entry }) => entry);
}
