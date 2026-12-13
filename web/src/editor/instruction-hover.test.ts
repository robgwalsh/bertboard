// @vitest-environment jsdom
import { ensureSyntaxTree } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { EditorView, activateHover } from "@codemirror/view";
import { afterEach, describe, expect, it, vi } from "vitest";
import { instructionAt, instructionHover } from "./instruction-hover";
import { ca65 } from "./languages";

const SOURCE = [
  "lda_score: LDA score ; then sta it",
  "  sta $0200",
  "  add_points sta",
  "lsr = 4",
].join("\n");

/** An editing state of `SOURCE`, highlighted to its end. */
function highlighted(): EditorState {
  const state = EditorState.create({ doc: SOURCE, extensions: [ca65] });
  ensureSyntaxTree(state, state.doc.length);
  return state;
}

/** The name of the instruction explained at the start of the `nth` (from 0) `word` in the source. */
function explainedAt(word: string, nth = 0): string | undefined {
  let at = -1;
  for (let i = 0; i <= nth; i++) {
    at = SOURCE.indexOf(word, at + 1);
  }
  expect(at, word).toBeGreaterThanOrEqual(0);
  return instructionAt(highlighted(), at, 1)?.entry.name;
}

describe("instructionAt", () => {
  it("knows an instruction in capitals or not, from either side of it", () => {
    expect(explainedAt("LDA")).toBe("LDA");
    expect(explainedAt("sta", 1)).toBe("STA");
    const end = SOURCE.indexOf("LDA") + 3;
    expect(instructionAt(highlighted(), end, -1)).toMatchObject({ from: end - 3, to: end });
    expect(instructionAt(highlighted(), end, 1), "the space after it").toBeUndefined();
  });

  it("leaves labels, comments, macros, operands and constants alone", () => {
    expect(explainedAt("lda_score")).toBeUndefined();
    expect(explainedAt("score ;")).toBeUndefined();
    expect(explainedAt("sta"), "in a comment").toBeUndefined();
    expect(explainedAt("add_points")).toBeUndefined();
    expect(explainedAt("sta", 2), "a macro's operand").toBeUndefined();
    expect(explainedAt("lsr"), "a constant").toBeUndefined();
  });
});

describe("instructionHover", () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  it("explains the instruction, and opens it in the Instruction Library", async () => {
    const open = { current: vi.fn<(name: string) => void>() };
    const view = new EditorView({
      parent: document.body,
      doc: SOURCE,
      extensions: [ca65, instructionHover(open)],
    });
    activateHover(view, SOURCE.indexOf("LDA"), 1);
    const tooltip = await vi.waitFor(() => {
      const shown = document.querySelector(".cm-instruction");
      if (shown === null) {
        throw new Error("no tooltip yet");
      }
      return shown;
    });
    expect(tooltip.textContent).toContain("LDA Load A");
    expect(tooltip.textContent).toContain("Copies a value into A");
    tooltip.querySelector("button")?.click();
    expect(open.current).toHaveBeenCalledExactlyOnceWith("LDA");
    view.destroy();
  });
});
