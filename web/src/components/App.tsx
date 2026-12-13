import { useCallback, useEffect, useMemo, useState, type DragEvent } from "react";
import { entryForMapper } from "../boards/catalogue";
import type { Exhibit } from "../explorer";
import { filesFromDrop } from "../files";
import type { Program } from "../session";
import { placeAt } from "../trace/events";
import { controllerFrame } from "../views/controller-model";
import { cycleRoute } from "../views/xray-model";
import { BuildDialog } from "./BuildDialog";
import { CodePanel } from "./CodePanel";
import { Console } from "./Console";
import { Credits, Notices, Scoreboard } from "./Credits";
import { Explorer } from "./Explorer";
import { HardwarePanel, type HardwareInspector } from "./hardware/HardwarePanel";
import { HeaderBar, type BarDialog } from "./HeaderBar";
import { InstructionDictionary } from "./InstructionDictionary";
import { PixelProvenance } from "./PixelProvenance";
import { PlayDialog } from "./PlayDialog";
import { useSession, useSessionState } from "./session-context";
import { PanelPagesContext, type PanelPage, type PanelPages } from "./panel-pages";
import { LAYOUT_KEYS, usePanes, useSwitch } from "./use-layout";
import { VideoCable } from "./VideoCable";
import { useWorkbench, useWorkbenchState } from "./workbench-context";

/** Whether a key event belongs to a control that handles keys itself. */
function ownedByControl(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    target.closest("button, input, select, textarea, [data-own-keys]") !== null
  );
}

/**
 * A page open over the Hardware panel (the Board Library), and the program
 * or home page console it was opened over. Opening anything else puts the
 * page away.
 */
interface PageOpen {
  readonly page: PanelPage;
  readonly over: Program | Exhibit | undefined;
}

/**
 * The whole page, on one pegboard: the bar's controls floating along the
 * top; below them, with nothing open, the Hardware panel alone, the home
 * page; otherwise the code or the Hardware panel, and the console standing
 * at the right (cabled to the board's video jack when the board is shown),
 * its front panel under its picture.
 * Pixel Provenance, while its switch in the bar is on, is a window floating
 * over all of it.
 */
export function App() {
  const session = useSession();
  const state = useSessionState();
  const workbench = useWorkbench();
  const { project } = useWorkbenchState();
  const [dragging, setDragging] = useState(false);
  const { code, hardware, toggleCode, showCode, toggleHardware, showHardware } = usePanes();
  const [trace, toggleTrace] = useSwitch(LAYOUT_KEYS.trace);
  const [dialog, setDialog] = useState<BarDialog>();
  const [opened, setOpened] = useState<PageOpen>();
  // The Instruction Dictionary, while it is open, and the instruction it was opened at.
  const [dictionary, setDictionary] = useState<{ readonly asked: string | undefined }>();
  // Whether the Pixel Provenance tool is on, so a click on the screen picks a pixel.
  const [picking, setPicking] = useState(false);
  /** Shows `page` over the Hardware panel. */
  const openPage = useCallback(
    (page: PanelPage) => {
      const { program, exhibit } = session.getState();
      setOpened({ page, over: program ?? exhibit });
    },
    [session],
  );
  const openBoard = useCallback(
    (entry: string | undefined) => {
      openPage({ entry });
    },
    [openPage],
  );
  const closePage = useCallback(() => {
    setOpened(undefined);
  }, []);
  const openDictionary = useCallback((asked?: string) => {
    setDictionary({ asked });
  }, []);
  const closeDictionary = useCallback(() => {
    setDictionary(undefined);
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
    setDictionary(undefined);
    void filesFromDrop(event.dataTransfer).then((files) => workbench.open(files));
  };

  const { program, snapshot, traffic, selected, status, exhibit, error, errorMapper, pixel } =
    state;
  const page =
    opened !== undefined && opened.over === (program ?? exhibit) ? opened.page : undefined;
  const pages = useMemo(
    (): PanelPages => ({
      boards: session.boards,
      page,
      openBoard,
      close: closePage,
    }),
    [session, page, openBoard, closePage],
  );
  const working = status !== "empty" || project !== undefined;
  const closeDialog = useCallback(() => {
    setDialog(undefined);
  }, []);
  // A game played from the home page keeps its Hardware panel; one played
  // over another, if made here, opens with its source showing.
  const play = useCallback(
    (made: boolean) => {
      setDialog(undefined);
      if (!working) {
        showHardware();
      } else if (made) {
        showCode();
      }
    },
    [working, showHardware, showCode],
  );
  // A game opened to build is opened for its source, wherever from.
  const openGame = useCallback(() => {
    setDialog(undefined);
    showCode();
  }, [showCode]);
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
      />
    );
  // The tool picks pixels while something is open, whatever panes are shown.
  const pickingShown = picking && working;
  const picked =
    pickingShown && pixel !== undefined && snapshot !== undefined && program !== undefined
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
        onToggleCode={toggleCode}
        hardware={hardware}
        onToggleHardware={toggleHardware}
        pixelTool={pickingShown}
        onTogglePixelTool={() => {
          if (pickingShown) {
            stopPicking();
          } else {
            session.forgetPixel();
            setPicking(true);
          }
        }}
        onOpenDictionary={openDictionary}
      />
      <PanelPagesContext value={pages}>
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
                      if (working && !hardware) {
                        toggleHardware();
                      }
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
                  onOpenDictionary={openDictionary}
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
              />
            )
          )}
        </div>
      </PanelPagesContext>
      {dialog === "play" && <PlayDialog onClose={closeDialog} onPlay={play} />}
      {dialog === "build" && <BuildDialog onClose={closeDialog} onOpenGame={openGame} />}
      {dictionary !== undefined && (
        <InstructionDictionary asked={dictionary.asked} onClose={closeDictionary} />
      )}
      {pickingShown && <PixelProvenance picked={picked} onClose={stopPicking} />}
      {!working && (
        <footer className="app__credits">
          Built on the work of many people, starting with{" "}
          <a href="https://tony-cruise.github.io/" target="_blank" rel="noreferrer">
            Tony Cruise's book
          </a>
          . <Credits /> · <Notices /> · <Scoreboard />
        </footer>
      )}
    </div>
  );
}
