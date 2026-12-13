import { type Diagnostic as LintDiagnostic, setDiagnostics } from "@codemirror/lint";
import { EditorState, type Extension, Prec } from "@codemirror/state";
import { EditorView, keymap, lineNumbers } from "@codemirror/view";
import { basicSetup } from "codemirror";
import { useEffect, useMemo, useRef, useState } from "react";
import { instructionHover } from "../editor/instruction-hover";
import { ca65, linkerConfig } from "../editor/languages";
import { runningLine, showRunningLine } from "../editor/running-line";
import { editorTheme } from "../editor/theme";
import { isAssembly } from "../project/project";
import { type PlacedDiagnostic, problemsByFile } from "../views/editor-model";
import { FileList } from "./FileList";

/** The files the editor shows, and what it may do with them. */
export interface SourceDocuments {
  /** The documents, by path, in the file list's order. */
  readonly paths: readonly string[];
  /** The one to show first. */
  readonly main: string | undefined;
  /** The program's other files, which are not text: listed after the documents. */
  readonly others: readonly { readonly path: string; readonly size: number }[];
  text(path: string): string;
  /** Takes each edit; undefined when the documents are only shown, not edited. */
  readonly edit: ((path: string, text: string) => void) | undefined;
  /** Builds and runs them (Ctrl+Enter); undefined when they cannot be built. */
  readonly build: (() => void) | undefined;
}

/** A line of a document. */
export interface DocumentLine {
  readonly path: string;
  readonly line: number;
}

interface SourceEditorProps {
  readonly documents: SourceDocuments;
  readonly diagnostics: readonly PlacedDiagnostic[];
  /** The line that ran at the selected cycle, if it is in one of the documents. */
  readonly running: DocumentLine | undefined;
  /** Whether to bring the running line into view when it moves: while paused. */
  readonly follow: boolean;
  /** Picks the first cycle a line ran; clicking its number calls it. */
  readonly onPickLine: ((line: DocumentLine) => void) | undefined;
  /** Opens the Instruction Dictionary at the instruction called `name`. */
  readonly onOpenInstruction: (name: string) => void;
}

/** What the editor's extensions call, each whatever its ref holds when it happens. */
interface EditorHandlers {
  readonly pick: { readonly current: ((line: DocumentLine) => void) | undefined };
  readonly openInstruction: { readonly current: (name: string) => void };
}

function languageFor(path: string, { openInstruction }: EditorHandlers): Extension {
  if (isAssembly(path)) {
    return [ca65, instructionHover(openInstruction)];
  }
  return path.toLowerCase().endsWith(".cfg") ? linkerConfig : [];
}

/**
 * A new editing state for `path`. Edits go to the documents' `edit`, and a
 * click on a line number to the handlers' `pick`.
 */
function createState(
  documents: SourceDocuments,
  path: string,
  handlers: EditorHandlers,
): EditorState {
  const { edit, build } = documents;
  const { pick } = handlers;
  return EditorState.create({
    doc: documents.text(path),
    extensions: [
      Prec.highest(
        keymap.of([
          {
            key: "Mod-Enter",
            preventDefault: true,
            run: () => {
              build?.();
              return build !== undefined;
            },
          },
        ]),
      ),
      basicSetup,
      lineNumbers({
        domEventHandlers: {
          mousedown: (view, block) => {
            if (pick.current === undefined) {
              return false;
            }
            pick.current({ path, line: view.state.doc.lineAt(block.from).number });
            return true;
          },
        },
      }),
      languageFor(path, handlers),
      editorTheme,
      runningLine,
      edit === undefined
        ? EditorState.readOnly.of(true)
        : EditorView.updateListener.of((update) => {
            if (update.docChanged) {
              edit(path, update.state.doc.toString());
            }
          }),
    ],
  });
}

/** The diagnostics about `path`, as CodeMirror marks them in its text. */
function marks(state: EditorState, diagnostics: readonly PlacedDiagnostic[], path: string) {
  const { doc } = state;
  return diagnostics
    .filter((diagnostic) => diagnostic.path === path && diagnostic.line !== undefined)
    .map((diagnostic): LintDiagnostic => {
      const line = doc.line(Math.min(Math.max(diagnostic.line ?? 1, 1), doc.lines));
      return {
        from: line.from,
        to: line.to,
        severity: diagnostic.severity === "note" ? "info" : diagnostic.severity,
        message: diagnostic.message,
      };
    });
}

/** Moves the cursor to the start of `lineNumber` and shows it. */
function goToLine(view: EditorView, lineNumber: number): void {
  const { doc } = view.state;
  const line = doc.line(Math.min(Math.max(lineNumber, 1), doc.lines));
  view.dispatch({
    selection: { anchor: line.from },
    effects: EditorView.scrollIntoView(line.from, { y: "center" }),
  });
  view.focus();
}

/**
 * The program's source in an editor: the files listed down its side, the
 * latest build's errors marked in place and listed below, and the line
 * running at the selected cycle lit. Ctrl+Enter builds and runs.
 */
export function SourceEditor({
  documents,
  diagnostics,
  running,
  follow,
  onPickLine,
  onOpenInstruction,
}: SourceEditorProps) {
  const [active, setActive] = useState(documents.main);
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView>(null);
  /** Each file's editing state, kept while another file is shown, for its undo history. */
  const statesRef = useRef(new Map<string, EditorState>());
  /** A line to show once the file being switched to is open. */
  const pendingLineRef = useRef<number>(undefined);
  const pickRef = useRef(onPickLine);
  const openInstructionRef = useRef(onOpenInstruction);

  useEffect(() => {
    pickRef.current = onPickLine;
    openInstructionRef.current = onOpenInstruction;
  }, [onPickLine, onOpenInstruction]);

  // While following, a running line in another file brings that file up.
  const target = follow && running !== undefined ? `${running.path}:${String(running.line)}` : "";
  const [followed, setFollowed] = useState(target);
  if (target !== followed) {
    setFollowed(target);
    if (running !== undefined && target !== "" && running.path !== active) {
      setActive(running.path);
    }
  }

  useEffect(() => {
    const host = hostRef.current;
    if (host === null || active === undefined) {
      return;
    }
    const states = statesRef.current;
    const view = new EditorView({
      parent: host,
      state:
        states.get(active) ??
        createState(documents, active, { pick: pickRef, openInstruction: openInstructionRef }),
    });
    viewRef.current = view;
    if (pendingLineRef.current !== undefined) {
      goToLine(view, pendingLineRef.current);
      pendingLineRef.current = undefined;
    }
    return () => {
      states.set(active, view.state);
      view.destroy();
      viewRef.current = null;
    };
  }, [active, documents]);

  useEffect(() => {
    const view = viewRef.current;
    if (view !== null && active !== undefined) {
      view.dispatch(setDiagnostics(view.state, marks(view.state, diagnostics, active)));
    }
  }, [diagnostics, active]);

  const runningPath = running?.path;
  const runningNumber = running?.line;
  useEffect(() => {
    const view = viewRef.current;
    if (view !== null) {
      showRunningLine(view, runningPath === active ? runningNumber : undefined, follow);
    }
  }, [runningPath, runningNumber, active, follow]);

  const problems = useMemo(() => problemsByFile(diagnostics), [diagnostics]);

  const show = (diagnostic: PlacedDiagnostic) => {
    const { path, line } = diagnostic;
    if (path === undefined || line === undefined) {
      return;
    }
    const view = viewRef.current;
    if (path === active && view !== null) {
      goToLine(view, line);
    } else {
      pendingLineRef.current = line;
      setActive(path);
    }
  };

  return (
    <div className="source-editor">
      <div className="source-editor__layout">
        <FileList
          paths={documents.paths}
          others={documents.others}
          active={active}
          problems={problems}
          running={runningPath}
          onSelect={setActive}
        />
        <div className="source-editor__main">
          <div
            ref={hostRef}
            className="source-editor__host"
            role="tabpanel"
            aria-label={active}
            data-own-keys
          />
          {diagnostics.length > 0 && (
            <ol className="problems" aria-label="Problems">
              {diagnostics.map((diagnostic, index) => (
                // Each build replaces the list, and two messages can be the same.
                // eslint-disable-next-line @eslint-react/no-array-index-key -- the order never changes
                <li key={index}>
                  <button
                    type="button"
                    className={`problem problem--${diagnostic.severity}`}
                    disabled={diagnostic.path === undefined || diagnostic.line === undefined}
                    onClick={() => {
                      show(diagnostic);
                    }}
                  >
                    <span className="problem__severity">{diagnostic.severity}</span>
                    {diagnostic.file !== undefined && (
                      <span className="problem__where">
                        {diagnostic.file}:{diagnostic.line}
                      </span>
                    )}
                    <span className="problem__message">{diagnostic.message}</span>
                  </button>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
    </div>
  );
}
