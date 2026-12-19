import { Suspense, lazy, useCallback, useEffect, useMemo, useState, type DragEvent } from "react";
import { entryForMapper } from "../boards/catalogue";
import { filesFromDrop } from "../files";
import { placeAt } from "../trace/events";
import { controllerFrame } from "../views/controller-model";
import { SIGNALS } from "../views/netlist/signals";
import { cycleRoute } from "../views/xray-model";
import { BuildDialog } from "./BuildDialog";
import { CodePanel } from "./CodePanel";
import { Console } from "./Console";
import { Explorer } from "./Explorer";
import type { Tour } from "./hardware/BoardLights";
import { HardwarePanel, type HardwareInspector } from "./hardware/HardwarePanel";
import { HeaderBar, type BarDialog } from "./HeaderBar";
import { InstructionLibrary } from "./InstructionLibrary";
import { LearnDialog, type Lesson } from "./LearnDialog";
import type { RunningBoard } from "./library/BoardLibrary";
import { LibraryDialog } from "./library/LibraryDialog";
import { CrumbsSlotContext } from "./crumbs-slot";
import { OpenBoardContext } from "./open-board";
import { PixelProvenance } from "./PixelProvenance";
import { PlayDialog } from "./PlayDialog";
import { useSession, useSessionState } from "./session-context";
import { LAYOUT_KEYS, useDismissal, usePanes, type Opened } from "./use-layout";
import { VideoCable } from "./VideoCable";
import { useWorkbench, useWorkbenchState } from "./workbench-context";

/** Board Paint, fetched when first opened: few who play will paint a board. */
const BoardPaint = lazy(async () => ({ default: (await import("./paint/BoardPaint")).BoardPaint }));

/** Whether a key event belongs to a control that handles keys itself. */
function ownedByControl(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    target.closest("button, input, select, textarea, [data-own-keys]") !== null
  );
}

/**
 * The whole page, on one pegboard: the bar's controls floating along the
 * top; below them, with nothing open, the Hardware panel alone, the home
 * page; otherwise the code or the Hardware panel, and the console standing
 * at the right (cabled to the board's video jack when the board is shown),
 * its front panel under its picture.
 * Pixel Provenance, while its switch in the bar is on, is a window floating
 * over all of it, and Board Paint, opened from the same menu, covers it.
 */
export function App() {
  const session = useSession();
  const state = useSessionState();
  const workbench = useWorkbench();
  const { project } = useWorkbenchState();
  const [dragging, setDragging] = useState(false);
  const { status } = state;
  // A project, while the workbench has one; else a ROM, while the console has a program.
  const opened: Opened | undefined =
    project !== undefined ? "project" : status === "empty" ? undefined : "rom";
  const { code, hardware, toggleCode, toggleHardware, choose } = usePanes(opened);
  // Each game or project opened starts with the trace off, as the tape and
  // registers are a lot to take in at first; a project's rebuilds keep it.
  const openedId =
    project !== undefined
      ? `project ${String(project.id)}`
      : state.program === undefined
        ? undefined
        : `rom ${String(state.program.id)}`;
  const [trace, setTrace] = useState(false);
  const [traceFor, setTraceFor] = useState(openedId);
  if (openedId !== traceFor) {
    setTraceFor(openedId);
    setTrace(false);
  }
  const toggleTrace = useCallback(() => {
    setTrace((on) => !on);
  }, []);
  // The tip pointing out the Code and Hardware switches, shown over a ROM until put away.
  const [tipDismissed, dismissTip] = useDismissal(LAYOUT_KEYS.panesTip);
  const tip = opened === "rom" && !tipDismissed;
  const [dialog, setDialog] = useState<BarDialog>();
  // What was opened to learn from, if anything is, and where in it.
  const [lesson, setLesson] = useState<Lesson>();
  // The signal followed across the Hardware panel's board, if one is.
  const [tour, setTour] = useState<Tour>();
  // Whether the Pixel Provenance tool is on, so a click on the screen picks a pixel.
  const [picking, setPicking] = useState(false);
  // Whether Board Paint is open.
  const [painting, setPainting] = useState(false);
  // The bar's place for the Hardware panel's breadcrumb, once the bar is drawn.
  const [crumbsSlot, setCrumbsSlot] = useState<HTMLDivElement | null>(null);
  const openPaint = useCallback(() => {
    setPainting(true);
  }, []);
  const closePaint = useCallback(() => {
    setPainting(false);
  }, []);
  const openBoard = useCallback((entry: string) => {
    setLesson({ page: "boards", entry });
  }, []);
  const openInstruction = useCallback((asked: string) => {
    setLesson({ page: "instructions", asked });
  }, []);
  const closeLesson = useCallback(() => {
    setLesson(undefined);
  }, []);

  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        ownedByControl(event.target) ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey
      ) {
        return;
      }
      if (session.keyDown(event.code, event.repeat)) {
        event.preventDefault();
      }
    };
    const up = (event: KeyboardEvent) => {
      if (session.keyUp(event.code)) {
        event.preventDefault();
      }
    };
    const blur = () => {
      session.releaseKeys();
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, [session]);

  const drop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    setDialog(undefined);
    setLesson(undefined);
    void filesFromDrop(event.dataTransfer).then((files) => workbench.open(files));
  };

  const { program, snapshot, traffic, selected, exhibit, error, errorMapper, pixel } = state;
  // The running board, for the Board Library to mark and follow.
  const board = program?.cartridge.board;
  const banks = snapshot?.banks;
  const running = useMemo(
    (): RunningBoard | undefined => (board === undefined ? undefined : { board, banks }),
    [board, banks],
  );
  const working = opened !== undefined;
  const closeDialog = useCallback(() => {
    setDialog(undefined);
  }, []);
  // A new project is for writing: its source comes up.
  const startProject = useCallback(() => {
    setDialog(undefined);
    choose("project", "code");
  }, [choose]);
  // Using a switch is what the tip was for, so it is not shown again. A
  // tour ends with the board, or was not to be seen while it was away.
  const switchPane = (toggle: () => void) => () => {
    if (tip) {
      dismissTip();
    }
    setTour(undefined);
    toggle();
  };
  const learn = useCallback((chosen: Lesson) => {
    setDialog(undefined);
    setLesson(chosen);
  }, []);
  // The tour is on the Hardware panel's board: on the home page it is
  // there already; beside a game it takes the code's place, if it is not.
  const startTour = useCallback(() => {
    const [signal] = SIGNALS;
    setDialog(undefined);
    if (signal === undefined) {
      return;
    }
    if (opened !== undefined && !hardware) {
      choose(opened, "hardware");
    }
    setTour({ signal, stop: 0 });
  }, [opened, hardware, choose]);
  const missingBoard = errorMapper === undefined ? undefined : entryForMapper(errorMapper);
  const route =
    snapshot === undefined || selected === undefined || program === undefined
      ? undefined
      : cycleRoute(
          snapshot.events.addrs[selected] ?? 0,
          snapshot.events.kinds[selected] ?? 0,
          snapshot.events.data[selected] ?? 0,
          session.placeName(placeAt(snapshot.events, selected)),
          program.cartridge,
        );

  const padFrame = useMemo(
    () => (snapshot === undefined ? undefined : controllerFrame(snapshot.events)),
    [snapshot],
  );
  const inspector = useMemo(
    (): HardwareInspector | undefined =>
      snapshot === undefined
        ? undefined
        : {
            chipsAt: (index) => session.chipStateAt(snapshot, index),
            placeName: (place) => session.placeName(place),
            vramWriter: (addr) => session.vramWriter(addr),
            palette: session.palette,
            opcodes: session.opcodes,
          },
    [session, snapshot],
  );
  /** The Hardware panel, once there is something to show. */
  const hardwarePanel = () =>
    traffic !== undefined &&
    program !== undefined &&
    snapshot !== undefined &&
    padFrame !== undefined &&
    inspector !== undefined && (
      <HardwarePanel
        traffic={traffic}
        cartridge={program.cartridge}
        snapshot={snapshot}
        inspector={inspector}
        route={route}
        pads={{ frame: padFrame, held: snapshot.buttons }}
        selected={selected}
        onSelect={(index) => {
          session.select(index);
        }}
        videoOut
        tour={tour}
        onTour={setTour}
      />
    );
  // The tool picks pixels while a game is loaded, whatever panes are shown.
  const pickingShown = picking && program !== undefined;
  const picked =
    pickingShown && pixel !== undefined && snapshot !== undefined
      ? { pixel, snapshot, files: program.files }
      : undefined;
  const stopPicking = () => {
    session.forgetPixel();
    setPicking(false);
  };
  // With source, the trace sits beside it and the code pane needs more room;
  // without, the trace is all the pane holds.
  const source =
    project !== undefined || program?.sources.some((lines) => lines !== undefined) === true;
  // The console stands at the right, after the code or the Hardware panel,
  // cabled to the board's video jack; with both off it stands alone, centred.
  const workspace = [
    "workspace",
    code && "workspace--code",
    code && trace && source && "workspace--trace",
    hardware && "workspace--cabled",
    !code && !hardware && "workspace--alone",
  ]
    .filter((name) => name !== false)
    .join(" ");

  return (
    <div
      className={dragging ? "app app--dragging" : "app"}
      onDragOver={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(event) => {
        if (event.currentTarget === event.target) {
          setDragging(false);
        }
      }}
      onDrop={drop}
    >
      <HeaderBar
        working={working}
        onOpen={setDialog}
        onClose={() => {
          void workbench.close();
        }}
        code={code}
        onToggleCode={switchPane(toggleCode)}
        hardware={hardware}
        onToggleHardware={switchPane(toggleHardware)}
        tip={tip}
        onDismissTip={dismissTip}
        pixelTool={pickingShown}
        onTogglePixelTool={() => {
          if (pickingShown) {
            stopPicking();
          } else {
            session.forgetPixel();
            setPicking(true);
          }
        }}
        onOpenPaint={openPaint}
        crumbs={setCrumbsSlot}
      />
      <CrumbsSlotContext value={crumbsSlot}>
        <OpenBoardContext value={openBoard}>
          <div className="app__body">
            {error !== undefined && (
              <p className="banner banner--error" role="alert">
                {error}
                {missingBoard !== undefined && (
                  <>
                    {" "}
                    <button
                      type="button"
                      className="banner__action"
                      onClick={() => {
                        openBoard(missingBoard.id);
                      }}
                    >
                      Read about {missingBoard.name} ›
                    </button>
                  </>
                )}
              </p>
            )}
            {program?.warnings.map((warning) => (
              <p className="banner" key={warning}>
                {warning}
              </p>
            ))}
            {working ? (
              <main className={workspace}>
                {hardware && <VideoCable />}
                {code && (
                  <CodePanel
                    trace={trace}
                    onToggleTrace={toggleTrace}
                    onOpenInstruction={openInstruction}
                  />
                )}
                {hardware && (
                  <section className="views" aria-label="Visualizers">
                    <div className="panels">{hardwarePanel()}</div>
                  </section>
                )}
                <Console picking={pickingShown} />
              </main>
            ) : (
              exhibit !== undefined && (
                <Explorer
                  exhibit={exhibit}
                  onFillSlot={() => {
                    setDialog("play");
                  }}
                  tour={tour}
                  onTour={setTour}
                />
              )
            )}
          </div>
        </OpenBoardContext>
      </CrumbsSlotContext>
      {dialog === "play" && <PlayDialog onClose={closeDialog} />}
      {dialog === "build" && <BuildDialog onClose={closeDialog} onNewProject={startProject} />}
      {dialog === "learn" && (
        <LearnDialog onClose={closeDialog} onChoose={learn} onTour={startTour} />
      )}
      {lesson?.page === "boards" && (
        <LibraryDialog
          supported={session.boards}
          running={running}
          entry={lesson.entry}
          onClose={closeLesson}
        />
      )}
      {lesson?.page === "instructions" && (
        <InstructionLibrary asked={lesson.asked} onClose={closeLesson} />
      )}
      {pickingShown && <PixelProvenance picked={picked} onClose={stopPicking} />}
      {painting && (
        <Suspense fallback={null}>
          <BoardPaint onClose={closePaint} />
        </Suspense>
      )}
    </div>
  );
}
