/** What an instruction is for: the Instruction Library's sections. */
export type InstructionGroup =
  | "load"
  | "maths"
  | "bits"
  | "compare"
  | "branch"
  | "jump"
  | "stack"
  | "flags"
  | "other"
  | "unofficial";

/** One of the 6502's instructions, explained for someone new to assembly. */
export interface InstructionEntry {
  /** Its mnemonic as the emulator core names it, in capitals: `LDA`. */
  readonly name: string;
  /** Other names assemblers and references give it. */
  readonly aka?: readonly string[];
  /** What the mnemonic is short for. */
  readonly standsFor: string;
  readonly group: InstructionGroup;
  /** What it does, in one sentence: all the editor's tooltip says. */
  readonly summary: string;
  /** When to use it, and what to watch for. */
  readonly detail: string;
  /** One line of ca65 source, and what it does in words. */
  readonly example: { readonly code: string; readonly result: string };
  /** The letters of the flags it can change, in the status register's order: `NVDIZC`. */
  readonly flags: string;
}
