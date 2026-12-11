/**
 * Marks the line of source that ran at the selected bus cycle, as the
 * Terminal's source pane did before the editor took its place.
 */
import { type EditorState, StateEffect, StateField } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView } from "@codemirror/view";

const setRunningLine = StateEffect.define<number | undefined>();

const mark = Decoration.line({ class: "cm-running-line", attributes: { "aria-current": "step" } });

const runningLineField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(marks, transaction) {
    let next = marks.map(transaction.changes);
    for (const effect of transaction.effects) {
      if (effect.is(setRunningLine)) {
        const line = effect.value;
        const { doc } = transaction.state;
        next =
          line === undefined || line < 1 || line > doc.lines
            ? Decoration.none
            : Decoration.set([mark.range(doc.line(line).from)]);
      }
    }
    return next;
  },
  provide: (field) => EditorView.decorations.from(field),
});

/** The extension that lets {@link showRunningLine} mark a line. */
export const runningLine = runningLineField;

/** The marked line's number, if one is marked. */
export function runningLineOf(state: EditorState): number | undefined {
  const marks = state.field(runningLineField, false);
  if (marks === undefined || marks.size === 0) {
    return undefined;
  }
  return state.doc.lineAt(marks.iter().from).number;
}

/**
 * Marks `line` (from 1; undefined for none) as the one running, and scrolls
 * it into the middle of the view if `reveal` is set.
 */
export function showRunningLine(view: EditorView, line: number | undefined, reveal: boolean): void {
  const effects: StateEffect<unknown>[] = [setRunningLine.of(line)];
  const { doc } = view.state;
  if (reveal && line !== undefined && line >= 1 && line <= doc.lines) {
    effects.push(EditorView.scrollIntoView(doc.line(line).from, { y: "center" }));
  }
  view.dispatch({ effects });
}
