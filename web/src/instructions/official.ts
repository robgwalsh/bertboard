/**
 * The 6502's 56 documented instructions.
 *
 * Reference: <https://www.nesdev.org/wiki/Instruction_reference>; the flags
 * are those the emulator core changes (`execute.rs`).
 */
import type { InstructionEntry } from "./types";

const LOAD: readonly InstructionEntry[] = [
  {
    name: "LDA",
    standsFor: "Load A",
    group: "load",
    summary: "Copies a value into A, the CPU's main working register.",
    detail:
      "The most common instruction of all: to do almost anything with a value, you load it into A first. Memory keeps its copy.",
    example: { code: "lda #$05", result: "A is now 5." },
    flags: "NZ",
  },
  {
    name: "LDX",
    standsFor: "Load X",
    group: "load",
    summary: "Copies a value into X, a register used for counting and indexing.",
    detail: "Often sets up a loop: load X with how many times to go round, then count it down.",
    example: { code: "ldx #$08", result: "X is now 8." },
    flags: "NZ",
  },
  {
    name: "LDY",
    standsFor: "Load Y",
    group: "load",
    summary: "Copies a value into Y, a register used for counting and indexing.",
    detail:
      "Y does the same work as X, and is the one to use for stepping through memory that a pointer leads to: lda (pointer),y.",
    example: { code: "ldy #$00", result: "Y is now 0." },
    flags: "NZ",
  },
  {
    name: "STA",
    standsFor: "Store A",
    group: "load",
    summary: "Copies A into memory.",
    detail:
      "The other half of LDA: load a value, then store it somewhere. Storing to an address that belongs to a chip, such as $2000, gives that chip an order instead of saving a number.",
    example: { code: "sta $0200", result: "Address $0200 now holds what is in A." },
    flags: "",
  },
  {
    name: "STX",
    standsFor: "Store X",
    group: "load",
    summary: "Copies X into memory.",
    detail: "Saves you going through A when the value is already in X.",
    example: { code: "stx $10", result: "Address $10 now holds what is in X." },
    flags: "",
  },
  {
    name: "STY",
    standsFor: "Store Y",
    group: "load",
    summary: "Copies Y into memory.",
    detail: "Saves you going through A when the value is already in Y.",
    example: { code: "sty $11", result: "Address $11 now holds what is in Y." },
    flags: "",
  },
  {
    name: "TAX",
    standsFor: "Transfer A to X",
    group: "load",
    summary: "Copies A into X.",
    detail: "Use it when you have worked out an index in A and want to look something up with it.",
    example: { code: "tax", result: "X is now the same as A." },
    flags: "NZ",
  },
  {
    name: "TAY",
    standsFor: "Transfer A to Y",
    group: "load",
    summary: "Copies A into Y.",
    detail: "Also a quick way to keep A's value safe for a moment; TYA brings it back.",
    example: { code: "tay", result: "Y is now the same as A." },
    flags: "NZ",
  },
  {
    name: "TXA",
    standsFor: "Transfer X to A",
    group: "load",
    summary: "Copies X into A.",
    detail: "X can only be counted up or down by 1, so move it to A to do more with it.",
    example: { code: "txa", result: "A is now the same as X." },
    flags: "NZ",
  },
  {
    name: "TYA",
    standsFor: "Transfer Y to A",
    group: "load",
    summary: "Copies Y into A.",
    detail: "Y can only be counted up or down by 1, so move it to A to do more with it.",
    example: { code: "tya", result: "A is now the same as Y." },
    flags: "NZ",
  },
];

const MATHS: readonly InstructionEntry[] = [
  {
    name: "ADC",
    standsFor: "Add with Carry",
    group: "maths",
    summary: "Adds a value to A, plus 1 more if the carry flag is set.",
    detail:
      "There is no plain add, so put CLC before it unless you want the extra 1. A sum over 255 wraps round and sets the carry, which is how numbers bigger than one byte are added: low bytes first, then high bytes with the carry.",
    example: { code: "adc #$03", result: "A goes up by 3 (if CLC came first)." },
    flags: "NVZC",
  },
  {
    name: "SBC",
    standsFor: "Subtract with Carry",
    group: "maths",
    summary: "Subtracts a value from A, and 1 more if the carry flag is clear.",
    detail:
      "There is no plain subtract, so put SEC before it unless you want the extra 1 taken. If the answer would go below 0 it wraps round and the carry is cleared, which means a borrow.",
    example: { code: "sbc #$03", result: "A goes down by 3 (if SEC came first)." },
    flags: "NVZC",
  },
  {
    name: "INC",
    standsFor: "Increment memory",
    group: "maths",
    summary: "Adds 1 to a value in memory.",
    detail: "255 goes round to 0. It works on memory only: there is no INC for A on this CPU.",
    example: { code: "inc $10", result: "The number at address $10 goes up by 1." },
    flags: "NZ",
  },
  {
    name: "INX",
    standsFor: "Increment X",
    group: "maths",
    summary: "Adds 1 to X.",
    detail: "The usual way to step to the next item in a loop. 255 goes round to 0.",
    example: { code: "inx", result: "X goes up by 1." },
    flags: "NZ",
  },
  {
    name: "INY",
    standsFor: "Increment Y",
    group: "maths",
    summary: "Adds 1 to Y.",
    detail: "The usual way to step to the next item in a loop. 255 goes round to 0.",
    example: { code: "iny", result: "Y goes up by 1." },
    flags: "NZ",
  },
  {
    name: "DEC",
    standsFor: "Decrement memory",
    group: "maths",
    summary: "Subtracts 1 from a value in memory.",
    detail:
      "Good for timers: DEC one every frame, and a BEQ after it catches the moment it reaches 0. 0 goes round to 255.",
    example: { code: "dec $10", result: "The number at address $10 goes down by 1." },
    flags: "NZ",
  },
  {
    name: "DEX",
    standsFor: "Decrement X",
    group: "maths",
    summary: "Subtracts 1 from X.",
    detail:
      "Followed by BNE, it makes the classic countdown loop: go round again until X reaches 0.",
    example: { code: "dex", result: "X goes down by 1." },
    flags: "NZ",
  },
  {
    name: "DEY",
    standsFor: "Decrement Y",
    group: "maths",
    summary: "Subtracts 1 from Y.",
    detail:
      "Followed by BNE, it makes the classic countdown loop: go round again until Y reaches 0.",
    example: { code: "dey", result: "Y goes down by 1." },
    flags: "NZ",
  },
];

const BITS: readonly InstructionEntry[] = [
  {
    name: "AND",
    standsFor: "Bitwise AND",
    group: "bits",
    summary: "Keeps only the bits of A that are also 1 in a value, and turns the rest off.",
    detail:
      "Use it to look at some bits and ignore the others, such as one button out of the eight on a controller.",
    example: { code: "and #%00001111", result: "A keeps its low four bits; the high four are 0." },
    flags: "NZ",
  },
  {
    name: "ORA",
    standsFor: "Bitwise OR with A",
    group: "bits",
    summary: "Turns on every bit of A that is 1 in a value, and leaves the rest alone.",
    detail: "Use it to switch bits on without disturbing their neighbours.",
    example: { code: "ora #%10000000", result: "A's top bit is now 1; the others are unchanged." },
    flags: "NZ",
  },
  {
    name: "EOR",
    standsFor: "Exclusive OR",
    group: "bits",
    summary: "Flips every bit of A that is 1 in a value, and leaves the rest alone.",
    detail:
      "Doing it twice puts A back as it was, so it makes a good on/off switch. Other CPUs call it XOR.",
    example: { code: "eor #%11111111", result: "Every 1 in A becomes 0, and every 0 becomes 1." },
    flags: "NZ",
  },
  {
    name: "ASL",
    standsFor: "Arithmetic Shift Left",
    group: "bits",
    summary: "Moves every bit one place to the left, which multiplies the number by 2.",
    detail:
      "A 0 comes in at the right, and the bit pushed out of the left goes into the carry flag. Two in a row multiply by 4, three by 8.",
    example: { code: "asl a", result: "A is doubled." },
    flags: "NZC",
  },
  {
    name: "LSR",
    standsFor: "Logical Shift Right",
    group: "bits",
    summary: "Moves every bit one place to the right, which divides the number by 2.",
    detail:
      "A 0 comes in at the left, and the bit pushed out of the right, the remainder, goes into the carry flag. Two in a row divide by 4, three by 8.",
    example: { code: "lsr a", result: "A is halved, rounding down." },
    flags: "NZC",
  },
  {
    name: "ROL",
    standsFor: "Rotate Left",
    group: "bits",
    summary: "Moves every bit one place to the left, filling the gap with the carry flag.",
    detail:
      "Like ASL, but the old carry comes in at the right. After an ASL on the low byte, ROL on the high byte doubles a two-byte number. It also collects controller buttons one bit at a time.",
    example: {
      code: "rol $10",
      result: "The bits at address $10 move left, and the old carry joins at the right.",
    },
    flags: "NZC",
  },
  {
    name: "ROR",
    standsFor: "Rotate Right",
    group: "bits",
    summary: "Moves every bit one place to the right, filling the gap with the carry flag.",
    detail:
      "Like LSR, but the old carry comes in at the left. After an LSR on the high byte, ROR on the low byte halves a two-byte number.",
    example: {
      code: "ror $10",
      result: "The bits at address $10 move right, and the old carry joins at the left.",
    },
    flags: "NZC",
  },
];

const COMPARE: readonly InstructionEntry[] = [
  {
    name: "CMP",
    standsFor: "Compare with A",
    group: "compare",
    summary: "Compares A with a value, ready for a branch to act on the answer.",
    detail:
      "A does not change; only the flags do. After it, BEQ goes if they were equal, BNE if not, BCS if A was the same or bigger, and BCC if A was smaller.",
    example: { code: "cmp #$0A", result: "The flags now say how A compares with 10." },
    flags: "NZC",
  },
  {
    name: "CPX",
    standsFor: "Compare with X",
    group: "compare",
    summary: "Compares X with a value, ready for a branch to act on the answer.",
    detail: "Mostly used at the end of a loop that counts up, to see whether X has got there yet.",
    example: { code: "cpx #$20", result: "The flags now say how X compares with 32." },
    flags: "NZC",
  },
  {
    name: "CPY",
    standsFor: "Compare with Y",
    group: "compare",
    summary: "Compares Y with a value, ready for a branch to act on the answer.",
    detail: "Mostly used at the end of a loop that counts up, to see whether Y has got there yet.",
    example: { code: "cpy #$20", result: "The flags now say how Y compares with 32." },
    flags: "NZC",
  },
  {
    name: "BIT",
    standsFor: "Bit Test",
    group: "compare",
    summary: "Checks the bits of a value in memory without changing A.",
    detail:
      "The value's top two bits go straight into the N and V flags, so BIT then BPL can wait on a chip's ready bit. The zero flag is set if the value and A have no 1s in common.",
    example: {
      code: "bit $2002",
      result: "N now says whether the PPU has finished drawing the picture.",
    },
    flags: "NVZ",
  },
];

const BRANCH: readonly InstructionEntry[] = [
  {
    name: "BEQ",
    standsFor: "Branch if Equal",
    group: "branch",
    summary: "Jumps to a label if the last result was 0, or the last comparison was equal.",
    detail:
      "Otherwise the program just carries on to the next line. Branches reach only about 127 bytes either way; to go further, branch over a JMP.",
    example: { code: "beq done", result: "Goes to done if the zero flag is set." },
    flags: "",
  },
  {
    name: "BNE",
    standsFor: "Branch if Not Equal",
    group: "branch",
    summary: "Jumps to a label if the last result was not 0, or the last comparison was not equal.",
    detail: "The usual end of a loop: DEX then BNE goes round again until X reaches 0.",
    example: { code: "bne loop", result: "Goes back to loop unless the zero flag is set." },
    flags: "",
  },
  {
    name: "BCS",
    standsFor: "Branch if Carry Set",
    group: "branch",
    summary: "Jumps to a label if the carry flag is set.",
    detail: "After a CMP, it means “if the register was the same or bigger”.",
    example: { code: "bcs done", result: "Goes to done if the carry flag is set." },
    flags: "",
  },
  {
    name: "BCC",
    standsFor: "Branch if Carry Clear",
    group: "branch",
    summary: "Jumps to a label if the carry flag is clear.",
    detail: "After a CMP, it means “if the register was smaller”.",
    example: { code: "bcc loop", result: "Goes back to loop if the carry flag is clear." },
    flags: "",
  },
  {
    name: "BMI",
    standsFor: "Branch if Minus",
    group: "branch",
    summary: "Jumps to a label if the top bit of the last result was 1.",
    detail: "The top bit is 1 for 128 to 255, the numbers that stand for negatives.",
    example: { code: "bmi done", result: "Goes to done if the negative flag is set." },
    flags: "",
  },
  {
    name: "BPL",
    standsFor: "Branch if Plus",
    group: "branch",
    summary: "Jumps to a label if the top bit of the last result was 0.",
    detail:
      "The top bit is 0 for 0 to 127. After BIT $2002, it loops until the PPU has finished drawing the picture.",
    example: { code: "bpl loop", result: "Goes back to loop unless the negative flag is set." },
    flags: "",
  },
  {
    name: "BVS",
    standsFor: "Branch if Overflow Set",
    group: "branch",
    summary: "Jumps to a label if the overflow flag is set.",
    detail:
      "Overflow means adding or subtracting signed numbers went past -128 or 127. BIT also sets it, from a value's second-highest bit.",
    example: { code: "bvs done", result: "Goes to done if the overflow flag is set." },
    flags: "",
  },
  {
    name: "BVC",
    standsFor: "Branch if Overflow Clear",
    group: "branch",
    summary: "Jumps to a label if the overflow flag is clear.",
    detail: "The opposite of BVS. Most programs need neither.",
    example: { code: "bvc loop", result: "Goes back to loop if the overflow flag is clear." },
    flags: "",
  },
];

const JUMP: readonly InstructionEntry[] = [
  {
    name: "JMP",
    standsFor: "Jump",
    group: "jump",
    summary: "Carries on from another place in the program, always.",
    detail:
      "Like a branch with no condition, and it can reach anywhere. With brackets, as in jmp (pointer), it goes to the address stored in memory there.",
    example: { code: "jmp loop", result: "The next instruction to run is the one at loop." },
    flags: "",
  },
  {
    name: "JSR",
    standsFor: "Jump to Subroutine",
    group: "jump",
    summary: "Runs a subroutine, then comes back to the next line.",
    detail:
      "The 6502's function call. It puts the place to come back to on the stack, where the subroutine's RTS finds it. A, X and Y are shared with the subroutine, so it may change them.",
    example: { code: "jsr subroutine", result: "Runs subroutine, then carries on from here." },
    flags: "",
  },
  {
    name: "RTS",
    standsFor: "Return from Subroutine",
    group: "jump",
    summary: "Ends a subroutine and goes back to just after the JSR that called it.",
    detail:
      "It takes the place to go back to off the stack, so anything the subroutine pushed there must be pulled off first.",
    example: { code: "rts", result: "Back to the line after the JSR." },
    flags: "",
  },
  {
    name: "RTI",
    standsFor: "Return from Interrupt",
    group: "jump",
    summary: "Ends an interrupt handler and goes back to whatever was interrupted.",
    detail:
      "An interrupt is hardware cutting in, such as the PPU at the end of every picture. RTI restores the flags as well as the place; A, X and Y are for the handler to save and restore.",
    example: { code: "rti", result: "The interrupted code carries on where it was." },
    flags: "NVDIZC",
  },
  {
    name: "BRK",
    standsFor: "Break",
    group: "jump",
    summary: "Interrupts the program on purpose and runs the IRQ handler.",
    detail:
      "Games seldom use it. Its code is $00, so a program that wanders into empty memory often runs one: an unexpected BRK usually means something went wrong earlier.",
    example: { code: "brk", result: "The IRQ handler runs." },
    flags: "I",
  },
];

const STACK: readonly InstructionEntry[] = [
  {
    name: "PHA",
    standsFor: "Push A",
    group: "stack",
    summary: "Saves A on top of the stack.",
    detail:
      "The stack is a pile of bytes kept at $0100–$01FF: the last one put on is the first one off. Push A to keep it safe while you use A for something else.",
    example: { code: "pha", result: "A's value is on the stack; A still has it too." },
    flags: "",
  },
  {
    name: "PLA",
    standsFor: "Pull A",
    group: "stack",
    summary: "Takes the top value off the stack and puts it in A.",
    detail:
      "Undoes a PHA. Every push needs its pull before the subroutine ends, or RTS goes to the wrong place.",
    example: { code: "pla", result: "A is now what was last pushed." },
    flags: "NZ",
  },
  {
    name: "PHP",
    standsFor: "Push Processor status",
    group: "stack",
    summary: "Saves all the flags on top of the stack.",
    detail: "Keeps the answer of a comparison safe while other instructions change the flags.",
    example: { code: "php", result: "The flags are on the stack, packed into one byte." },
    flags: "",
  },
  {
    name: "PLP",
    standsFor: "Pull Processor status",
    group: "stack",
    summary: "Takes the top value off the stack and sets all the flags from it.",
    detail: "Undoes a PHP.",
    example: { code: "plp", result: "The flags are as they were at the PHP." },
    flags: "NVDIZC",
  },
  {
    name: "TXS",
    standsFor: "Transfer X to Stack pointer",
    group: "stack",
    summary: "Copies X into S, the register that says where the top of the stack is.",
    detail:
      "Nearly every program does it once, as it starts: LDX #$FF then TXS gives it an empty stack.",
    example: { code: "txs", result: "The stack's top is now where X says." },
    flags: "",
  },
  {
    name: "TSX",
    standsFor: "Transfer Stack pointer to X",
    group: "stack",
    summary: "Copies S, the register that says where the top of the stack is, into X.",
    detail: "Lets you look at values on the stack without taking them off. Seldom needed.",
    example: { code: "tsx", result: "X now says where the stack's top is." },
    flags: "NZ",
  },
];

const FLAG: readonly InstructionEntry[] = [
  {
    name: "CLC",
    standsFor: "Clear Carry",
    group: "flags",
    summary: "Turns the carry flag off.",
    detail: "Put it before an ADC so that no extra 1 is added.",
    example: { code: "clc", result: "Ready to add." },
    flags: "C",
  },
  {
    name: "SEC",
    standsFor: "Set Carry",
    group: "flags",
    summary: "Turns the carry flag on.",
    detail: "Put it before an SBC so that no extra 1 is taken away.",
    example: { code: "sec", result: "Ready to subtract." },
    flags: "C",
  },
  {
    name: "SEI",
    standsFor: "Set Interrupt disable",
    group: "flags",
    summary: "Makes the CPU ignore IRQ interrupts.",
    detail:
      "Usually a program's very first instruction, so nothing cuts in while it starts up. NMI, the interrupt at the end of every picture, still gets through.",
    example: { code: "sei", result: "IRQs wait until a CLI." },
    flags: "I",
  },
  {
    name: "CLI",
    standsFor: "Clear Interrupt disable",
    group: "flags",
    summary: "Lets IRQ interrupts through again.",
    detail: "For games that use IRQs from the cartridge or the sound chip, once they are set up.",
    example: { code: "cli", result: "IRQs are answered again." },
    flags: "I",
  },
  {
    name: "CLD",
    standsFor: "Clear Decimal",
    group: "flags",
    summary: "Turns the decimal flag off, which makes no difference on the NES.",
    detail:
      "On other 6502s the flag makes ADC and SBC work in decimal. The NES's CPU has that left out, but many programs still clear it at the start out of habit.",
    example: { code: "cld", result: "The decimal flag is off." },
    flags: "D",
  },
  {
    name: "SED",
    standsFor: "Set Decimal",
    group: "flags",
    summary: "Turns the decimal flag on, which makes no difference on the NES.",
    detail:
      "The NES's CPU remembers the flag but has no decimal arithmetic, so ADC and SBC work as they always do.",
    example: { code: "sed", result: "The decimal flag is on, and nothing else changes." },
    flags: "D",
  },
  {
    name: "CLV",
    standsFor: "Clear Overflow",
    group: "flags",
    summary: "Turns the overflow flag off.",
    detail: "Seldom needed, as ADC, SBC and BIT set the flag afresh each time.",
    example: { code: "clv", result: "The overflow flag is off." },
    flags: "V",
  },
];

const OTHER: readonly InstructionEntry[] = [
  {
    name: "NOP",
    standsFor: "No Operation",
    group: "other",
    summary: "Does nothing, and takes two CPU cycles doing it.",
    detail: "Used for short, exact delays, or to leave room in a program.",
    example: { code: "nop", result: "Two cycles go by." },
    flags: "",
  },
];

/** Every documented instruction, by group, the ones met first leading each. */
export const OFFICIAL_INSTRUCTIONS: readonly InstructionEntry[] = [
  ...LOAD,
  ...MATHS,
  ...BITS,
  ...COMPARE,
  ...BRANCH,
  ...JUMP,
  ...STACK,
  ...FLAG,
  ...OTHER,
];
