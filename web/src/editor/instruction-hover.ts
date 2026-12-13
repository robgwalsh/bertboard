/**
 * Explains the instruction the pointer rests on in a small tooltip: what
 * its mnemonic is short for and what it does, from the Instruction
 * Library, with a way to its full entry there.
 */
import { syntaxTree } from "@codemirror/language";
import type { EditorState, Extension } from "@codemirror/state";
import { hoverTooltip } from "@codemirror/view";
import { instructionNamed } from "../instructions/catalogue";
import type { InstructionEntry } from "../instructions/types";

/** How long the pointer rests on an instruction before it is explained. */
const HOVER_MS = 150;

/** An instruction in the source: where its mnemonic is, and its entry. */
export interface InstructionInSource {
  readonly from: number;
  readonly to: number;
  readonly entry: InstructionEntry;
}

/**
 * The instruction whose mnemonic is on the given side of `pos`, if one is.
 * The highlighter says what is a mnemonic, so the same letters in a
 * comment, a label or a macro's name are not.
 */
export function instructionAt(
  state: EditorState,
  pos: number,
  side: -1 | 1,
): InstructionInSource | undefined {
  const { name, from, to } = syntaxTree(state).resolveInner(pos, side);
  const entry = name === "mnemonic" ? instructionNamed(state.sliceDoc(from, to)) : undefined;
  return entry === undefined ? undefined : { from, to, entry };
}

/** The tooltip's contents for `entry`; its button calls `onOpen`. */
function explanation(entry: InstructionEntry, onOpen: () => void): HTMLElement {
  const name = document.createElement("strong");
  name.textContent = entry.name;
  const heading = document.createElement("p");
  heading.append(name, ` ${entry.standsFor}`);
  const summary = document.createElement("p");
  summary.textContent = entry.summary;
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = "Open in the Instruction Library ›";
  button.addEventListener("click", onOpen);

  const dom = document.createElement("div");
  dom.className = "cm-instruction";
  dom.append(heading, summary, button);
  return dom;
}

/**
 * The extension that explains instructions under the pointer. The tooltip's
 * button calls whatever `open` holds when it is pressed, with the
 * instruction's name.
 */
export function instructionHover(open: { readonly current: (name: string) => void }): Extension {
  return hoverTooltip(
    (view, pos, side) => {
      const found = instructionAt(view.state, pos, side);
      if (found === undefined) {
        return null;
      }
      const { from, to, entry } = found;
      return {
        pos: from,
        end: to,
        above: true,
        create: () => ({
          dom: explanation(entry, () => {
            open.current(entry.name);
          }),
        }),
      };
    },
    { hoverTime: HOVER_MS, hideOnChange: true },
  );
}
