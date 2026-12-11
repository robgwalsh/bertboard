/**
 * Syntax highlighting for ca65 assembly and ld65 linker configs, as
 * CodeMirror stream languages: line-by-line tokenizers, which suit these
 * line-oriented formats.
 */
import { StreamLanguage, type StringStream } from "@codemirror/language";
import { tags } from "@lezer/highlight";

/** The 6502's 56 instructions. */
const MNEMONICS = new Set(
  (
    "adc and asl bcc bcs beq bit bmi bne bpl brk bvc bvs clc cld cli clv cmp cpx cpy dec dex " +
    "dey eor inc inx iny jmp jsr lda ldx ldy lsr nop ora pha php pla plp rol ror rti rts sbc " +
    "sec sed sei sta stx sty tax tay tsx txa txs tya"
  ).split(" "),
);

interface Ca65State {
  /** Whether the next word starts a statement: an instruction, a macro, or a definition. */
  statement: boolean;
}

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*/;

function tokenCa65(stream: StringStream, state: Ca65State): string | null {
  if (stream.sol()) {
    state.statement = true;
  }
  if (stream.eatSpace()) {
    return null;
  }
  if (stream.eat(";")) {
    stream.skipToEnd();
    return "comment";
  }
  if (stream.match(/^"(?:[^"\\]|\\.)*"?/) || stream.match(/^'(?:[^'\\]|\\.)'?/)) {
    return "string";
  }
  if (stream.match(/^\$[0-9A-Fa-f]+/) || stream.match(/^%[01]+/) || stream.match(/^\d+/)) {
    return "number";
  }
  // Unnamed labels and references to them: `:`, `:+`, `:--`.
  if (stream.match(/^:[+-]*/)) {
    return "label";
  }
  if (stream.match(/^\.[A-Za-z_][A-Za-z0-9_]*/)) {
    state.statement = false;
    return "directive";
  }
  // Cheap local labels, `@loop`, and normal ones.
  if (stream.match(/^@[A-Za-z0-9_]+/) || stream.match(IDENTIFIER)) {
    const word = stream.current();
    const atStatement = state.statement;
    if (stream.match(/^\s*:(?![+-])/, false) !== null) {
      stream.match(/^\s*:/);
      return "label";
    }
    state.statement = false;
    if (atStatement && stream.match(/^\s*:?=/, false) !== null) {
      return "constant";
    }
    if (atStatement) {
      return MNEMONICS.has(word.toLowerCase()) ? "mnemonic" : "macro";
    }
    return /^[axy]$/i.test(word) ? "register" : "identifier";
  }
  stream.next();
  return "operator";
}

/** ca65 assembly: the book's `.s` files and the template's. */
export const ca65 = StreamLanguage.define<Ca65State>({
  name: "ca65",
  startState: () => ({ statement: true }),
  token: tokenCa65,
  languageData: { commentTokens: { line: ";" } },
  tokenTable: {
    comment: tags.lineComment,
    string: tags.string,
    number: tags.number,
    label: tags.labelName,
    directive: tags.processingInstruction,
    constant: tags.definition(tags.constant(tags.variableName)),
    mnemonic: tags.keyword,
    macro: tags.macroName,
    register: tags.atom,
    identifier: tags.variableName,
    operator: tags.operator,
  },
});

function tokenLinkerConfig(stream: StringStream): string | null {
  if (stream.eatSpace()) {
    return null;
  }
  if (stream.eat("#")) {
    stream.skipToEnd();
    return "comment";
  }
  if (stream.match(/^"[^"]*"?/)) {
    return "string";
  }
  if (stream.match(/^\$[0-9A-Fa-f]+/) || stream.match(/^\d+/) || stream.match(/^%[OSA]/)) {
    return "number";
  }
  if (stream.match(IDENTIFIER)) {
    // Section names are capitalised; attributes are followed by `=`.
    if (stream.match(/^\s*=/, false) !== null) {
      return "attribute";
    }
    return /^[A-Z]+$/.test(stream.current()) && stream.match(/^\s*\{/, false) !== null
      ? "section"
      : "name";
  }
  stream.next();
  return "operator";
}

/** ld65 linker configs: the memory map that places each segment. */
export const linkerConfig = StreamLanguage.define<null>({
  name: "ld65-config",
  startState: () => null,
  token: tokenLinkerConfig,
  languageData: { commentTokens: { line: "#" } },
  tokenTable: {
    comment: tags.lineComment,
    string: tags.string,
    number: tags.number,
    section: tags.heading,
    attribute: tags.propertyName,
    name: tags.variableName,
    operator: tags.operator,
  },
});
