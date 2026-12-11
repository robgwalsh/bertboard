import type { Language } from "@codemirror/language";
import { highlightTree, tagHighlighter, tags } from "@lezer/highlight";
import { describe, expect, it } from "vitest";
import { ca65, linkerConfig } from "./languages";

const highlighter = tagHighlighter([
  { tag: tags.lineComment, class: "comment" },
  { tag: tags.string, class: "string" },
  { tag: tags.number, class: "number" },
  { tag: tags.labelName, class: "label" },
  { tag: tags.processingInstruction, class: "directive" },
  { tag: tags.definition(tags.constant(tags.variableName)), class: "constant" },
  { tag: tags.keyword, class: "mnemonic" },
  { tag: tags.macroName, class: "macro" },
  { tag: tags.atom, class: "register" },
  { tag: tags.variableName, class: "identifier" },
  { tag: tags.heading, class: "section" },
  { tag: tags.propertyName, class: "attribute" },
]);

/** Each highlighted word of `text`, with its class. */
function highlight(language: Language, text: string): [string, string][] {
  const tree = language.parser.parse(text);
  const spans: [string, string][] = [];
  highlightTree(tree, highlighter, (from, to, classes) => {
    spans.push([text.slice(from, to), classes]);
  });
  return spans;
}

describe("ca65", () => {
  it("tells instructions, labels, directives, macros and operands apart", () => {
    expect(
      highlight(
        ca65,
        [
          "PPUCTRL = $2000 ; the PPU's control register",
          "@loop: lda (ptr), y",
          "  vram_set_address $3F00",
          '.byte "NES", %0001, 26',
          "  jmp :-",
        ].join("\n"),
      ),
    ).toEqual([
      ["PPUCTRL", "constant"],
      ["$2000", "number"],
      ["; the PPU's control register", "comment"],
      ["@loop:", "label"],
      ["lda", "mnemonic"],
      ["ptr", "identifier"],
      ["y", "register"],
      ["vram_set_address", "macro"],
      ["$3F00", "number"],
      [".byte", "directive"],
      ['"NES"', "string"],
      ["%0001", "number"],
      ["26", "number"],
      ["jmp", "mnemonic"],
      [":-", "label"],
    ]);
  });

  it("knows instructions in any case, and only at the start of a statement", () => {
    expect(highlight(ca65, "start: LDA lda").map(([, kind]) => kind)).toEqual([
      "label",
      "mnemonic",
      "identifier",
    ]);
  });
});

describe("linkerConfig", () => {
  it("highlights sections, attributes and values", () => {
    expect(highlight(linkerConfig, "MEMORY {\n  PRG: start = $8000, file = %O; # ROM\n}")).toEqual([
      ["MEMORY", "section"],
      ["PRG", "identifier"],
      ["start", "attribute"],
      ["$8000", "number"],
      ["file", "attribute"],
      ["%O", "number"],
      ["# ROM", "comment"],
    ]);
  });
});
