import { Suspense, lazy, useMemo } from "react";
import type { FrameSnapshot } from "../emulator";
import type { Program } from "../session";
import { eventAtCycle, placeAt, registersAt, stepAt } from "../trace/events";
import { mainFile, placeDiagnostics } from "../views/editor-model";
import { linkSources } from "../views/source-links";
import { causeOf, firstFetchAt } from "../views/terminal-model";
import type { DocumentLine, SourceDocuments } from "./SourceEditor";
import { BuildButton } from "./BuildControls";
import { useSession, useSessionState } from "./session-context";
import { TracePane } from "./TracePane";
import { useWorkbench, useWorkbenchState } from "./workbench-context";

// The editor brings CodeMirror: load it when the code is first shown.
const SourceEditor = lazy(async () => ({
  default: (await import("./SourceEditor")).SourceEditor,
}));

/** The selected cycle, the registers at its instruction, and that instruction's first cycle. */
function selectionIn(snapshot: FrameSnapshot, selected: number | undefined) {
  const { events, steps } = snapshot;
  const current = selected ?? events.count - 1;
  const cycle = events.cycles[causeOf(events, current)];
  const step = cycle === undefined ? undefined : stepAt(steps, cycle);
  return {
    current,
    registers: step === undefined ? undefined : registersAt(steps, step),
    // The instruction's first cycle reads its opcode's place, which tells
    // banks apart where the program counter cannot.
    start: step === undefined ? undefined : eventAtCycle(events, steps.cycles[step] ?? 0n),
  };
}

/** The sources opened with a ROM, to show read-only; undefined if none were. */
function sourcesOf(program: Program): SourceDocuments | undefined {
  const shown = program.files.flatMap((file, index) => {
    const lines = program.sources[index];
    return lines === undefined ? [] : [{ path: file.name, text: lines.join("\n") }];
  });
  const [first] = shown;
  return first === undefined
    ? undefined
    : {
        paths: shown.map((file) => file.path),
        main: first.path,
        others: [],
        text: (path) => shown.find((file) => file.path === path)?.text ?? "",
        edit: undefined,
        build: undefined,
      };
}

interface CodePanelProps {
  /** Whether the trace (registers and bus tape) is shown beside the source. */
  readonly trace: boolean;
  readonly onToggleTrace: () => void;
  /** Opens the Instruction Dictionary, at the instruction called `name` if one is given. */
  readonly onOpenDictionary: (name?: string) => void;
}

/**
 * The program's source, editable when it is a project, under the controls
 * that run and step the console, with the trace of the selected frame beside
 * it: the line that ran at the selected cycle is lit, and a line's number
 * selects the first cycle it ran.
 */
export function CodePanel({ trace, onToggleTrace, onOpenDictionary }: CodePanelProps) {
  const session = useSession();
  const workbench = useWorkbench();
  const { program, snapshot, summary, selected, status } = useSessionState();
  const { project, result } = useWorkbenchState();
  const paused = status === "paused";

  // A project's documents must outlive its builds, each of which loads a new
  // program: the editor keeps its views while they stay the same.
  const projectDocuments = useMemo(
    (): SourceDocuments | undefined =>
      project === undefined
        ? undefined
        : {
            paths: project.files.filter((file) => file.editable).map((file) => file.path),
            main: mainFile(project.files),
            others: project.files.filter((file) => !file.editable),
            text: (path) => workbench.text(path) ?? "",
            edit: (path, text) => {
              workbench.edit(path, text);
            },
            build: () => {
              void workbench.build();
            },
          },
    [project, workbench],
  );
  const programDocuments = useMemo(
    (): SourceDocuments | undefined => (program === undefined ? undefined : sourcesOf(program)),
    [program],
  );
  const documents = projectDocuments ?? programDocuments;

  const diagnostics = useMemo(
    () => (project === undefined ? [] : placeDiagnostics(result?.diagnostics ?? [], project.files)),
    [result, project],
  );
  const links = useMemo(
    () =>
      program === undefined || documents === undefined
        ? undefined
        : linkSources(program.files, documents.paths),
    [program, documents],
  );

  const selection = snapshot === undefined ? undefined : selectionIn(snapshot, selected);
  const events = snapshot?.events;
  const location =
    events === undefined || selection?.start === undefined
      ? undefined
      : session.locate(placeAt(events, selection.start));
  const runningPath = location === undefined ? undefined : links?.pathOf(location.file);
  const running: DocumentLine | undefined =
    trace && location !== undefined && runningPath !== undefined
      ? { path: runningPath, line: location.line }
      : undefined;

  const select = (index: number) => {
    session.pause();
    session.select(index);
  };
  const pickLine =
    trace && events !== undefined && links !== undefined
      ? ({ path, line }: DocumentLine) => {
          const file = links.fileOf(path);
          const index =
            file === undefined ? undefined : firstFetchAt(events, session.placesOf({ file, line }));
          if (index !== undefined) {
            select(index);
          }
        }
      : undefined;

  // Without source, the trace is the whole pane, and the header says why.
  const missing =
    documents !== undefined
      ? undefined
      : program?.files.length === 0
        ? "No source: open the ROM together with the .dbg file ld65 wrote for it, and its .s files."
        : "No source: the program's source files were not among the files opened.";
  const showTrace = trace || missing !== undefined;
  const name = project?.name ?? program?.romName;
  return (
    <section className="code" aria-labelledby="code-title">
      <header className="pane-header">
        <div className="pane-header__title">
          <h2 id="code-title">Code</h2>
          {missing === undefined && name !== undefined && (
            <span className="pane-header__detail">{name}</span>
          )}
        </div>
        {project !== undefined && <BuildButton />}
        <button
          type="button"
          className="chip"
          aria-haspopup="dialog"
          title="What every instruction does, in plain words"
          onClick={() => {
            onOpenDictionary();
          }}
        >
          Instructions
        </button>
        {missing === undefined ? (
          <button
            type="button"
            className="chip"
            aria-pressed={trace}
            title="Show the registers and every bus cycle of the frame beside the source"
            onClick={onToggleTrace}
          >
            Trace
          </button>
        ) : (
          <p className="pane-header__note">{missing}</p>
        )}
      </header>
      <div
        className={
          showTrace && documents !== undefined ? "code__body code__body--trace" : "code__body"
        }
      >
        {documents !== undefined && (
          <Suspense fallback={<div className="source-editor" aria-busy="true" />}>
            <SourceEditor
              key={
                project === undefined
                  ? `program-${String(program?.id)}`
                  : `project-${String(project.id)}`
              }
              documents={documents}
              diagnostics={diagnostics}
              running={running}
              follow={paused}
              onPickLine={pickLine}
              onOpenInstruction={onOpenDictionary}
            />
          </Suspense>
        )}
        {showTrace &&
          (snapshot === undefined || summary === undefined || selection === undefined ? (
            <p className="code__empty">Nothing has run yet.</p>
          ) : (
            <TracePane
              snapshot={snapshot}
              summary={summary}
              current={selection.current}
              registers={selection.registers}
              paused={paused}
              onSelect={select}
            />
          ))}
      </div>
    </section>
  );
}
