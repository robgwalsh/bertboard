// @vitest-environment jsdom
import { EditorView, activateHover } from "@codemirror/view";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { directAssembler } from "../assembler/assembler";
import type { Toolchain } from "../assembler/toolchain";
import type { EmulatorModule } from "../emulator";
import { loadTestModule } from "../test/wasm";
import { FakeResizeObserver } from "../test/resize-observer";
import type { OpenedFile } from "../files";
import { Session } from "../session";
import { indexedDbStore } from "../project/browser-store";
import { loadTestToolchain } from "../test/cc65";
import { FakePlatform, MemoryStateStore } from "../test/platform";
import { Workbench } from "../workbench";
import { BACKDROP_PROGRAM, nromImage, padsProgram } from "../test/rom";
import { GAMES } from "../games/catalogue";
import { gameRunner } from "../library/runner";
import { Library } from "../library/store";
import { MemoryLibraryStore } from "../test/library";
import { EDGE, STEP } from "../views/tool-window";
import { App } from "./App";
import { LibraryContext } from "./library-context";
import { SessionContext } from "./session-context";
import { LAYOUT_KEYS } from "./use-layout";
import { WorkbenchContext } from "./workbench-context";

let wasm: EmulatorModule;
let toolchain: Toolchain;

beforeAll(async () => {
  [wasm, toolchain] = await Promise.all([loadTestModule(), loadTestToolchain()]);
});

/**
 * jsdom does no layout, so the virtual lists would measure no height and
 * render no rows. Give every element a fixed size, and let `scrollTo` move
 * `scrollTop` as a browser would. It has no canvas either, which the views
 * already cope with.
 */
beforeAll(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  Object.defineProperties(HTMLElement.prototype, {
    clientWidth: { configurable: true, get: () => 800 },
    clientHeight: { configurable: true, get: () => 400 },
  });
  // CodeMirror measures text with ranges, which jsdom cannot lay out.
  Range.prototype.getClientRects = () => ({
    length: 0,
    item: () => null,
    [Symbol.iterator]: [][Symbol.iterator],
  });
  Range.prototype.getBoundingClientRect = () => new DOMRect();
  Element.prototype.scrollTo = function scrollTo(
    this: Element,
    options?: ScrollToOptions | number,
  ) {
    if (typeof options === "object" && options.top !== undefined) {
      this.scrollTop = options.top;
      this.dispatchEvent(new Event("scroll"));
    }
  };
});

beforeAll(() => {
  vi.stubGlobal("ResizeObserver", FakeResizeObserver);
  // jsdom has dialogs without their methods.
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute("open");
  };
  // Nor does it scroll; the Board Library records which row it brought into view.
  Element.prototype.scrollIntoView = function scrollIntoView(this: Element) {
    scrolledTo.push(this);
  };
});

/** The elements scrolled into view since the test began. */
const scrolledTo: Element[] = [];

/** The editor's view, once CodeMirror has loaded. */
async function editorView(): Promise<EditorView> {
  return waitFor(() => {
    const editor = document.querySelector<HTMLElement>(".cm-editor");
    const view = editor === null ? null : EditorView.findFromDOM(editor);
    if (view === null) {
      throw new Error("no editor yet");
    }
    return view;
  });
}

// Most tests look at the code beside a ROM, which a ROM opened for the first time does not show.
beforeEach(() => {
  localStorage.setItem(LAYOUT_KEYS.romPanes, "code");
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  scrolledTo.length = 0;
});

/** The library's row for the board called `name`: its link to the board's wiki page. */
function boardRow(library: HTMLElement, name: string): HTMLElement {
  const heading = within(library).getByRole("heading", { level: 4, name });
  const row = heading.closest("li");
  if (row === null) {
    throw new Error(`no row for ${name}`);
  }
  return row;
}

const SOURCE = [
  "wait1:  bit PPUSTATUS",
  "        bpl wait1",
  "wait2:  bit PPUSTATUS",
  "        bpl wait2",
  "",
].join("\n");

/** Debug information placing the program's first two instructions on lines 1 and 2. */
const DEBUG_INFO = [
  "version\tmajor=2,minor=0",
  `file\tid=0,name="backdrop.s",size=${String(SOURCE.length)}`,
  'seg\tid=0,name="CODE",start=0x008000,size=0x0024,type=ro,ooffs=16',
  "span\tid=0,seg=0,start=0,size=3",
  "span\tid=1,seg=0,start=3,size=2",
  "line\tid=0,file=0,line=1,span=0",
  "line\tid=1,file=0,line=2,span=1",
  'sym\tid=0,name="wait1",val=0x8000,seg=0,type=lab',
].join("\n");

function opened(path: string, contents: Uint8Array<ArrayBuffer> | string): OpenedFile {
  const file = new File([contents], path);
  return { file, path, size: file.size };
}

/** Whether `later` comes after `earlier` in the document. */
function follows(later: Element, earlier: Element): boolean {
  return (earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
}

/** The first fetch of `addr` on the bus tape. */
function fetchOf(addr: string): HTMLElement {
  const fetch = within(screen.getByRole("listbox", { name: "Bus cycles this frame" }))
    .getAllByRole("option")
    .find((row) => row.textContent.includes("fetch") && row.textContent.includes(addr));
  if (fetch === undefined) {
    throw new Error(`no fetch of ${addr} on the tape`);
  }
  return fetch;
}

/** Switches the code's trace on, which each game opens without. */
function showTrace(): void {
  act(() => {
    screen.getByRole("button", { name: "Trace", pressed: false }).click();
  });
}

/** Switches the Hardware panel on, which puts the code away; returns its panel. */
function showHardware(): HTMLElement {
  act(() => {
    screen.getByRole("button", { name: "Hardware", pressed: false }).click();
  });
  return screen.getByRole("region", { name: "Hardware" });
}

/** Renders the app for `session`, with a workbench that builds on the test's thread. */
function renderApp(session: Session): Workbench {
  const workbench = new Workbench(
    session,
    directAssembler(toolchain),
    indexedDbStore(new IDBFactory()),
  );
  const library = new Library({
    games: GAMES,
    store: new MemoryLibraryStore(),
    states: new MemoryStateStore(),
    runner: gameRunner(session, workbench),
    load: () => Promise.reject(new Error("no games are fetched in these tests")),
  });
  render(
    <SessionContext value={session}>
      <WorkbenchContext value={workbench}>
        <LibraryContext value={library}>
          <App />
        </LibraryContext>
      </WorkbenchContext>
    </SessionContext>,
  );
  return workbench;
}

/** A session paused on its first frame of the backdrop program, with its source unless `bare`. */
async function pausedOnFirstFrame(bare = false): Promise<Session> {
  const platform = new FakePlatform();
  const session = new Session(wasm, platform);
  const rom = opened("backdrop.nes", nromImage(BACKDROP_PROGRAM));
  await session.open(
    bare ? [rom] : [rom, opened("backdrop.dbg", DEBUG_INFO), opened("backdrop.s", SOURCE)],
  );
  platform.refresh(0);
  session.pause();
  return session;
}

/** Opens the Play, the Build or the Learn dialog from the bar; returns it. */
function openFromBar(name: "Play" | "Build" | "Learn"): HTMLElement {
  act(() => {
    screen.getByRole("button", { name }).click();
  });
  return screen.getByRole("dialog", { name });
}

/** Opens `name` from the bar's Learn dialog; returns its own dialog. */
function learn(name: "Board Library" | "Instruction Library"): HTMLElement {
  const choices = openFromBar("Learn");
  act(() => {
    within(choices).getByRole("button", { name }).click();
  });
  expect(screen.queryByRole("dialog", { name: "Learn" }), "it gives way to the choice").toBeNull();
  return screen.getByRole("dialog", { name });
}

describe("App", () => {
  it("opens on the Hardware panel, a console with nothing in it, and nothing to switch", () => {
    const session = new Session(wasm, new FakePlatform());
    renderApp(session);
    expect(screen.getByRole("main").classList).toContain("explorer");
    const hardware = screen.getByRole("region", { name: "Hardware" });
    expect(within(hardware).getByText("PLAY A GAME ›")).toBeDefined();
    expect(screen.queryByRole("region", { name: "Console" })).toBeNull();
    expect(
      screen.queryByRole("heading", { name: "Game Library" }),
      "the library is in the Play dialog",
    ).toBeNull();
    expect(screen.queryByRole("button", { name: "Close" }), "nothing to close").toBeNull();
    expect(screen.queryByRole("button", { name: "Code" }), "nothing to switch").toBeNull();
    expect(screen.queryByRole("button", { name: "Hardware" })).toBeNull();
    expect(within(hardware).getByRole("link", { name: "Credits" })).toBeDefined();
    session.dispose();
  });

  it("shows the Download menu only while a game is loaded, and the Tools menu always", async () => {
    const session = new Session(wasm, new FakePlatform());
    renderApp(session);
    const menus = () =>
      ["Download", "Tools"].filter((name) => screen.queryByRole("button", { name }) !== null);
    /** What the Tools menu offers, opened and closed again. */
    const tools = () => {
      fireEvent.click(screen.getByRole("button", { name: "Tools" }));
      const menu = screen.getByRole("menu", { name: "Tools" });
      const offered = Array.from(menu.querySelectorAll("button"), (item) => item.textContent);
      fireEvent.click(screen.getByRole("button", { name: "Tools" }));
      return offered;
    };
    expect(menus(), "nothing loaded").toEqual(["Tools"]);
    expect(tools(), "no game to explain a pixel of").toEqual(["Board Paint"]);
    await act(() => session.open([opened("backdrop.nes", nromImage(BACKDROP_PROGRAM))]));
    expect(menus()).toEqual(["Download", "Tools"]);
    expect(tools()).toEqual(["Pixel Provenance", "Board Paint"]);
    act(() => {
      session.close();
    });
    expect(menus(), "closed again").toEqual(["Tools"]);
    session.dispose();
  });

  it("opens Board Paint from the Tools menu with nothing loaded, and closes it", async () => {
    const session = new Session(wasm, new FakePlatform());
    renderApp(session);
    fireEvent.click(screen.getByRole("button", { name: "Tools" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Board Paint" }));
    const paint = await screen.findByRole("dialog", { name: "Board Paint" });
    expect(paint.hasAttribute("open"), "a modal dialog, opened with showModal").toBe(true);
    fireEvent.click(within(paint).getByRole("button", { name: "Close Board Paint" }));
    expect(screen.queryByRole("dialog", { name: "Board Paint" })).toBeNull();
    session.dispose();
  });

  it("opens each thing to learn from in the Learn dialog, on the home page, and closes it", () => {
    const session = new Session(wasm, new FakePlatform());
    renderApp(session);
    expect(
      screen.queryByRole("button", { name: /Board Library/ }),
      "only in the Learn dialog",
    ).toBeNull();
    const library = learn("Board Library");
    expect(within(library).getByRole("heading", { level: 2, name: "Board Library" })).toBeDefined();
    expect(library.hasAttribute("open"), "a modal dialog, opened with showModal").toBe(true);
    expect(within(library).queryByText("Running now"), "nothing runs").toBeNull();
    expect(within(library).queryByRole("heading", { name: "In the console now" })).toBeNull();

    act(() => {
      fireEvent.change(within(library).getByRole("searchbox", { name: "Search the boards" }), {
        target: { value: "mhrom" },
      });
    });
    const row = boardRow(library, "GxROM");
    const link = within(row).getByRole("link");
    expect(link.getAttribute("href")).toBe("https://www.nesdev.org/wiki/GxROM");
    expect(link.getAttribute("target"), "the wiki opens in another tab").toBe("_blank");
    expect(within(row).getByText("Emulated")).toBeDefined();
    expect(within(row).getByRole("img", { name: "The GxROM board" })).toBeDefined();
    expect(within(row).getByRole("figure", { name: "CPU, $6000–$FFFF" })).toBeDefined();

    act(() => {
      within(library).getByRole("button", { name: "Close the Board Library" }).click();
    });
    expect(screen.queryByRole("dialog")).toBeNull();

    const instructions = learn("Instruction Library");
    // Escape, which the browser reports as the dialog's close.
    act(() => {
      fireEvent(instructions, new Event("close"));
    });
    expect(screen.queryByRole("dialog")).toBeNull();
    session.dispose();
  });

  it("starts the signal tour on the home page's board from the Learn dialog", () => {
    const session = new Session(wasm, new FakePlatform());
    renderApp(session);
    const choices = openFromBar("Learn");
    act(() => {
      within(choices).getByRole("button", { name: "Signal tour" }).click();
    });
    expect(screen.queryByRole("dialog")).toBeNull();
    const hardware = screen.getByRole("region", { name: "Hardware" });
    const tour = within(hardware).getByRole("region", { name: "Signal tour" });
    expect(tour.textContent).toContain("1 of 7");
    session.dispose();
  });

  it("puts the code away for the board when the tour starts beside a game", async () => {
    const platform = new FakePlatform();
    const session = new Session(wasm, platform);
    renderApp(session);
    await act(() => session.open([opened("backdrop.nes", nromImage(BACKDROP_PROGRAM))]));
    act(() => {
      platform.refresh(0);
    });
    expect(screen.getByRole("region", { name: "Code" })).toBeDefined();
    const choices = openFromBar("Learn");
    act(() => {
      within(choices).getByRole("button", { name: "Signal tour" }).click();
    });
    expect(screen.queryByRole("region", { name: "Code" })).toBeNull();
    const hardware = screen.getByRole("region", { name: "Hardware" });
    expect(within(hardware).getByRole("region", { name: "Signal tour" })).toBeDefined();
    act(() => {
      screen.getByRole("button", { name: "Code", pressed: false }).click();
    });
    act(() => {
      screen.getByRole("button", { name: "Hardware", pressed: false }).click();
    });
    expect(
      screen.queryByRole("region", { name: "Signal tour" }),
      "the tour ended when the board was put away",
    ).toBeNull();
    session.dispose();
  });

  it("links the home page to the conformance scoreboard on GitHub", () => {
    const session = new Session(wasm, new FakePlatform());
    renderApp(session);
    const link = screen.getByRole("link", { name: "Conformance Scoreboard" });
    expect(link.getAttribute("href")).toBe(
      "https://github.com/robgwalsh/bertboard/blob/main/docs/conformance.md",
    );
    expect(link.getAttribute("target"), "it opens in another tab").toBe("_blank");
    session.dispose();
  });

  it("opens the Play dialog from the empty cartridge slot", () => {
    const session = new Session(wasm, new FakePlatform());
    renderApp(session);
    const hardware = screen.getByRole("region", { name: "Hardware" });
    expect(hardware.querySelector('[data-chip="prg"]'), "no cartridge, so no ROM").toBeNull();
    act(() => {
      fireEvent.click(
        within(hardware).getByRole("button", { name: "Empty cartridge slot: play a game" }),
      );
    });
    expect(screen.getByRole("dialog", { name: "Play" })).toBeDefined();
    session.dispose();
  });

  it("follows the running board in the Board Library while the game runs on", async () => {
    const platform = new FakePlatform();
    const session = new Session(wasm, platform);
    renderApp(session);
    await act(() => session.open([opened("backdrop.nes", nromImage(BACKDROP_PROGRAM))]));
    act(() => {
      platform.refresh(0);
    });
    expect(screen.getByRole("region", { name: "Code" }), "the code wins at first").toBeDefined();
    const library = learn("Board Library");
    expect(session.getState().status).toBe("running");
    expect(screen.getByRole("region", { name: "Console" })).toBeDefined();
    const running = within(library).getByRole("region", { name: "In the console now" });
    const nrom = boardRow(running, "NROM");
    expect(within(nrom).getByText("Running now")).toBeDefined();
    expect(nrom.querySelector(".memory-map__now"), "NROM switches no banks").toBeNull();
    expect(
      within(library).getAllByRole("heading", { level: 4, name: "NROM" }),
      "listed once, first",
    ).toHaveLength(1);
    act(() => {
      within(library).getByRole("button", { name: "Close the Board Library" }).click();
    });
    expect(screen.queryByRole("dialog", { name: "Board Library" })).toBeNull();

    // The cartridge's own view opens the library at its board.
    const hardware = showHardware();
    const prg = hardware.querySelector('[data-chip="prg"]');
    if (prg === null) {
      throw new Error("no program ROM on the board");
    }
    act(() => {
      fireEvent.click(prg);
    });
    act(() => {
      fireEvent.click(within(hardware).getByRole("button", { name: /^Program ROM:/ }));
    });
    act(() => {
      screen.getByRole("button", { name: "The NROM board in the Board Library ›" }).click();
    });
    const asked = boardRow(screen.getByRole("dialog", { name: "Board Library" }), "NROM");
    expect(asked.classList).toContain("board-row--asked");
    expect(scrolledTo).toContain(asked);
    session.dispose();
  });

  it("names the board of a ROM it cannot run, and shows it in the Board Library", async () => {
    const session = new Session(wasm, new FakePlatform());
    renderApp(session);
    const rom = nromImage(BACKDROP_PROGRAM);
    rom[6] = ((rom[6] ?? 0) & 0x0f) | 0x50;
    await act(() => session.open([opened("castlevania3.nes", rom)]));
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("mapper 5 is not supported");
    act(() => {
      within(alert).getByRole("button", { name: "Read about MMC5 (ExROM) ›" }).click();
    });
    const library = screen.getByRole("dialog", { name: "Board Library" });
    const row = boardRow(library, "MMC5 (ExROM)");
    expect(row.classList).toContain("board-row--asked");
    expect(within(row).getByText("Not yet emulated")).toBeDefined();
    expect(scrolledTo).toContain(row);
    session.dispose();
  });

  it("explores the hardware with nothing running, every part opening", () => {
    // The controllers too.
    localStorage.setItem(LAYOUT_KEYS.controllers, "on");
    const session = new Session(wasm, new FakePlatform());
    renderApp(session);
    const hardware = screen.getByRole("region", { name: "Hardware" });
    expect(screen.getByRole("main").classList).toContain("explorer");
    expect(
      hardware.querySelector(".xray__caption"),
      "nothing runs, so nothing to caption",
    ).toBeNull();
    expect(screen.queryByRole("region", { name: "Console" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Run" }), "no console").toBeNull();
    expect(within(hardware).getByText("PLAY A GAME ›")).toBeDefined();

    // Every part opens on the empty frame, its chips as they power on.
    const parts = [...hardware.querySelectorAll("[data-chip]")].map((part) =>
      part.getAttribute("data-chip"),
    );
    expect(parts.length).toBeGreaterThan(6);
    expect(parts).toContain("pad1");
    expect(parts, "the slot is empty").not.toContain("prg");
    for (const chip of parts) {
      const part = hardware.querySelector(`[data-chip="${chip ?? ""}"]`);
      if (part === null) {
        throw new Error(`no part ${chip ?? ""} on the board`);
      }
      act(() => {
        fireEvent.click(part);
      });
      const zoom = screen.getByRole("navigation", { name: "Zoom" });
      expect(hardware.querySelector(".xray__caption")).toBeNull();
      act(() => {
        within(zoom).getByRole("button", { name: "Board" }).click();
      });
    }
    act(() => {
      fireEvent.click(within(hardware).getByRole("button", { name: /^CPU:/ }));
    });
    act(() => {
      fireEvent.click(within(hardware).getByRole("button", { name: /^PC/ }));
    });
    const dock = screen.getByRole("complementary", { name: "About this part" });
    expect(within(dock).getByText("Program counter")).toBeDefined();
    expect(within(dock).getByRole("group", { name: "PC" })).toBeDefined();
    session.dispose();
  });

  it("closes a ROM or a project after asking, going back to the home page", async () => {
    const session = await pausedOnFirstFrame();
    const workbench = renderApp(session);
    expect(screen.getByRole("button", { name: "Run" })).toBeDefined();
    const close = (what: string, answer: string) => {
      act(() => {
        screen.getByRole("button", { name: "Close" }).click();
      });
      const question = screen.getByRole("dialog", { name: `Close ${what}?` });
      act(() => {
        within(question).getByRole("button", { name: answer }).click();
      });
      expect(screen.queryByRole("dialog"), "the question is put away").toBeNull();
    };
    close("backdrop.nes", "Keep it open");
    expect(session.getState().program, "still open").toBeDefined();

    close("backdrop.nes", "Close the ROM");
    const home = () => screen.queryByRole("main")?.classList.contains("explorer");
    await waitFor(() => {
      expect(home()).toBe(true);
    });
    expect(session.getState().program).toBeUndefined();
    expect(screen.queryByRole("button", { name: "Run" }), "no console").toBeNull();

    await act(() => workbench.create("tutorial"));
    expect(home()).toBe(false);
    close("hello", "Close the project");
    await waitFor(() => {
      expect(home()).toBe(true);
    });
    expect(workbench.getState().project).toBeUndefined();
    session.dispose();
  });

  it("resets the console only after asking", async () => {
    const session = await pausedOnFirstFrame();
    renderApp(session);
    const reset = vi.spyOn(session, "reset");
    const answer = (choice: string) => {
      act(() => {
        screen.getByRole("button", { name: "Reset" }).click();
      });
      const question = screen.getByRole("dialog", { name: "Reset the console?" });
      act(() => {
        within(question).getByRole("button", { name: choice }).click();
      });
      expect(screen.queryByRole("dialog"), "the question is put away").toBeNull();
    };
    answer("Keep playing");
    expect(reset).not.toHaveBeenCalled();
    answer("Reset");
    expect(reset).toHaveBeenCalledOnce();
    session.dispose();
  });

  it("edits, builds and runs the tutorial project, and lists its problems", async () => {
    const session = new Session(wasm, new FakePlatform());
    renderApp(session);
    act(() => {
      screen.getByRole("button", { name: "Build" }).click();
    });
    act(() => {
      screen.getByRole("button", { name: "Tutorial project" }).click();
    });
    await waitFor(() => {
      expect(session.getState().program?.romName).toBe("hello.nes");
    });
    // A good build says nothing: the game running says it.
    const status = screen.getByRole("status", { name: "Build" });
    expect(status.textContent).toBe("");
    expect(await screen.findByRole("tab", { name: "hello.s", selected: true })).toBeDefined();

    const view = await editorView();
    expect(view.state.readOnly, "a project's source can be edited").toBe(false);
    expect(view.state.doc.line(1).text).toBe(
      "; Hello, NES: a smiley face you move with the D-pad.",
    );
    // Keys typed in the editor are text, not the console's buttons.
    fireEvent.keyDown(view.contentDOM, { code: "Space" });
    expect(session.getState().status).toBe("running");

    act(() => {
      view.dispatch({ changes: { from: 0, insert: "  lda nowhere\n" } });
    });
    act(() => {
      within(screen.getByRole("region", { name: "Code" }))
        .getByRole("button", { name: "Build & run" })
        .click();
    });
    await waitFor(() => {
      expect(status.textContent).toBe("Build failed: 1 error.");
    });
    const problems = screen.getByRole("list", { name: "Problems" });
    expect(problems.textContent).toContain("hello.s:1");
    expect(problems.textContent).toContain("Symbol ‘nowhere’ is undefined");
    expect(session.getState().program?.romName, "the last good build keeps running").toBe(
      "hello.nes",
    );

    act(() => {
      screen.getByRole("tab", { name: "nes.cfg" }).click();
    });
    expect(view.dom.isConnected, "each file has its own editor").toBe(false);
    act(() => {
      within(problems).getByRole("button").click();
    });
    const shown = EditorView.findFromDOM(
      document.querySelector<HTMLElement>(".cm-editor") ?? document.body,
    );
    expect(shown?.state.doc.lineAt(shown.state.selection.main.head).number).toBe(1);
    expect(shown?.state.doc.line(1).text, "the edit was kept").toBe("  lda nowhere");
    session.dispose();
  });

  it("opens the Play dialog: the library, with Open ROM… and the games made here", async () => {
    const session = await pausedOnFirstFrame();
    renderApp(session);
    expect(screen.queryByRole("dialog", { name: "Play" }), "closed").toBeNull();
    const play = openFromBar("Play");
    expect(play.hasAttribute("open"), "a modal dialog, opened with showModal").toBe(true);
    const games = within(play).getByRole("region", { name: "Game Library" });
    expect(within(games).getByRole("button", { name: "Open ROM…" })).toBeDefined();
    expect(within(games).getByRole("button", { name: "Play Gorlorn" })).toBeDefined();

    act(() => {
      within(play).getByRole("button", { name: "Close" }).click();
    });
    expect(screen.queryByRole("dialog", { name: "Play" })).toBeNull();

    // Escape closes it too, which the browser reports as the dialog's close.
    const reopened = openFromBar("Play");
    act(() => {
      fireEvent(reopened, new Event("close"));
    });
    expect(screen.queryByRole("dialog", { name: "Play" })).toBeNull();
    session.dispose();
  });

  it("opens a ROM picked in the Play dialog, and closes it", async () => {
    const session = new Session(wasm, new FakePlatform());
    renderApp(session);
    const play = openFromBar("Play");
    const rom = new File([nromImage(BACKDROP_PROGRAM)], "backdrop.nes");
    Object.defineProperty(rom, "webkitRelativePath", { value: "" });
    act(() => {
      fireEvent.change(within(play).getByLabelText("A ROM to open"), { target: { files: [rom] } });
    });
    expect(screen.queryByRole("dialog", { name: "Play" })).toBeNull();
    await waitFor(() => {
      expect(session.getState().program?.romName).toBe("backdrop.nes");
    });
    session.dispose();
  });

  it("starts a blank project from the Build dialog, and continues it once closed", async () => {
    const session = await pausedOnFirstFrame();
    const workbench = renderApp(session);
    const build = openFromBar("Build");
    expect(within(build).queryByRole("button", { name: /^Continue/ }), "none is kept").toBeNull();
    expect(within(build).getByRole("button", { name: "Open project…" })).toBeDefined();
    expect(within(build).getByRole("button", { name: "Tutorial project" })).toBeDefined();
    const create = within(build).getByRole("button", { name: "New project" });
    expect(create.getAttribute("aria-describedby")).not.toBeNull();
    act(() => {
      create.click();
    });
    expect(screen.queryByRole("dialog", { name: "Build" })).toBeNull();
    await waitFor(() => {
      expect(session.getState().program?.romName).toBe("game.nes");
    });
    expect(await screen.findByRole("tab", { name: "game.s", selected: true })).toBeDefined();
    const open = openFromBar("Build");
    expect(within(open).queryByRole("button", { name: /^Continue/ }), "it is open").toBeNull();

    await act(() => workbench.close());
    act(() => {
      within(open).getByRole("button", { name: "Continue game" }).click();
    });
    await waitFor(() => {
      expect(session.getState().program?.romName).toBe("game.nes");
    });
    session.dispose();
  });

  it("links the tape, the registers and the source to one selected cycle", async () => {
    const session = await pausedOnFirstFrame();
    renderApp(session);
    showTrace();

    const tape = screen.getByRole("listbox", { name: "Bus cycles this frame" });
    const selected = () => within(tape).getByRole("option", { selected: true });

    const firstFetch = within(tape)
      .getAllByRole("option")
      .find((row) => row.textContent.includes("fetch") && row.textContent.includes("$8000"));
    expect(firstFetch).toBeDefined();
    if (firstFetch === undefined) {
      return;
    }
    act(() => {
      fireEvent.click(firstFetch);
    });
    expect(selected()).toBe(firstFetch);
    const registers = screen.getByLabelText("Registers at the selected cycle");
    expect(registers.textContent).toContain("PC8000");

    // The source, as the ROM's debug information names it, is in the editor, read-only.
    const view = await editorView();
    expect(view.state.readOnly).toBe(true);
    expect(screen.getByRole("tab", { name: "backdrop.s", selected: true })).toBeDefined();
    await waitFor(() => {
      expect(document.querySelector("[aria-current='step']")?.textContent).toBe(
        "wait1:  bit PPUSTATUS",
      );
    });

    act(() => {
      fireEvent.keyDown(tape, { key: "ArrowDown" });
    });
    expect(selected().textContent).toContain("$8001");
    const secondFetch = within(tape)
      .getAllByRole("option")
      .find((row) => row.textContent.includes("fetch") && row.textContent.includes("$8003"));
    if (secondFetch === undefined) {
      throw new Error("no fetch of $8003 on the tape");
    }
    act(() => {
      fireEvent.click(secondFetch);
    });
    expect(selected().textContent).toMatch(/\$8003.*fetch/);
    expect(registers.textContent).toContain("PC8003");
    await waitFor(() => {
      expect(document.querySelector("[aria-current='step']")?.textContent).toBe(
        "        bpl wait1",
      );
    });

    // A line's number selects the first cycle it ran. jsdom lays nothing out,
    // so every number reads as line 1's.
    const number = document.querySelector(".cm-lineNumbers .cm-gutterElement");
    if (number === null) {
      throw new Error("no line numbers");
    }
    act(() => {
      fireEvent.mouseDown(number);
    });
    expect(selected()).toBe(firstFetch);
    expect(registers.textContent).toContain("PC8000");
    session.dispose();
  });

  it("draws the frame's traffic on the board, and follows the selected cycle", async () => {
    const session = await pausedOnFirstFrame();
    renderApp(session);
    // The cycle is picked on the trace, then the board shows it.
    showTrace();
    act(() => {
      fireEvent.click(fetchOf("$8000"));
    });
    showHardware();
    const board = screen.getByRole("group", { name: /^Bytes on each wire this frame/ });
    expect(board.getAttribute("aria-label")).toMatch(/CPU to cartridge: [\d,]+/);
    expect(within(board).getByText("CARTRIDGE · NROM · MAPPER 0")).toBeDefined();
    expect(
      screen.getByText(/^The CPU fetches an opcode from \$8000 \(wait1\) in PRG-ROM\.$/),
    ).toBeDefined();
    session.dispose();
  });

  it("opens the parts of the board, and shows their insides at the selected cycle", async () => {
    const session = await pausedOnFirstFrame();
    renderApp(session);
    showTrace();
    act(() => {
      fireEvent.click(fetchOf("$8000"));
    });
    const hardware = showHardware();

    // The cartridge's banks: 16 KiB of program ROM fills both halves of $8000–$FFFF.
    act(() => {
      fireEvent.click(within(hardware).getByRole("button", { name: /^Program ROM:/ }));
    });
    const zoom = screen.getByRole("navigation", { name: "Zoom" });
    expect(within(zoom).getByText("Cartridge").getAttribute("aria-current")).toBe("page");
    act(() => {
      fireEvent.click(within(hardware).getByRole("button", { name: /^Program ROM:/ }));
    });
    const prg = within(screen.getByRole("list", { name: "Program ROM banks" })).getAllByRole(
      "listitem",
    );
    expect(prg.map((bank) => bank.getAttribute("aria-label"))).toEqual([
      expect.stringMatching(/^Bank 0: at \$8000 \$C000, [\d,]+ reads$/),
      expect.stringMatching(/^Bank 1: at \$A000 \$E000, [\d,]+ reads$/),
    ]);
    act(() => {
      within(zoom).getByRole("button", { name: "Board" }).click();
    });
    expect(screen.queryByRole("navigation", { name: "Zoom" })).toBeNull();
    expect(document.activeElement?.getAttribute("data-chip")).toBe("prg");

    // The CPU's registers, as the instruction at the selected cycle left them.
    act(() => {
      fireEvent.click(within(hardware).getByRole("button", { name: /^CPU:/ }));
    });
    act(() => {
      fireEvent.click(within(hardware).getByRole("button", { name: /^PC/ }));
    });
    const dock = screen.getByRole("complementary", { name: "About this part" });
    expect(within(dock).getByText("Program counter")).toBeDefined();
    expect(within(dock).getByRole("group", { name: "PC" })).toBeDefined();
    expect(within(hardware).getByText(/^After the instruction at \$8000, at cycle/)).toBeDefined();

    // And the APU's, on the same chip, until Escape puts them away.
    act(() => {
      fireEvent.click(within(hardware).getByRole("button", { name: /^Pulse 1/ }));
    });
    expect(within(dock).getByText("Pulse channel 1")).toBeDefined();
    expect(within(dock).getByRole("button", { name: /let go/ })).toBeDefined();
    act(() => {
      fireEvent.keyDown(within(hardware).getByRole("button", { name: /^Pulse 1/ }), {
        key: "Escape",
      });
    });
    expect(within(dock).queryByRole("button", { name: /let go/ })).toBeNull();
    expect(
      within(screen.getByRole("navigation", { name: "Zoom" }))
        .getByText("CPU")
        .getAttribute("aria-current"),
    ).toBe("page");
    session.dispose();
  });

  it("switches the code, its trace and the Hardware panel, and remembers the panes", async () => {
    const session = await pausedOnFirstFrame();
    renderApp(session);
    const tape = () => screen.queryByRole("listbox", { name: "Bus cycles this frame" });

    expect(tape(), "the trace starts off").toBeNull();
    showTrace();
    expect(tape()).not.toBeNull();
    act(() => {
      screen.getByRole("button", { name: "Trace", pressed: true }).click();
    });
    expect(tape()).toBeNull();
    expect(screen.getByRole("region", { name: "Code" })).toBeDefined();
    act(() => {
      screen.getByRole("button", { name: "Code", pressed: true }).click();
    });
    expect(screen.queryByRole("region", { name: "Code" })).toBeNull();

    cleanup();
    renderApp(session);
    expect(
      screen.queryByRole("region", { name: "Code" }),
      "still off on the next visit",
    ).toBeNull();
    act(() => {
      screen.getByRole("button", { name: "Code", pressed: false }).click();
    });
    expect(tape()).toBeNull();

    // The code and the Hardware panel take turns, and both can be off.
    const code = () => screen.getByRole("button", { name: "Code" });
    const explorer = () => screen.getByRole("button", { name: "Hardware" });
    const hardware = () => screen.queryByRole("region", { name: "Hardware" });
    expect(hardware(), "the code is on, so the board is not").toBeNull();
    act(() => {
      explorer().click();
    });
    expect(explorer().getAttribute("aria-pressed")).toBe("true");
    expect(code().getAttribute("aria-pressed")).toBe("false");
    expect(hardware()).not.toBeNull();
    expect(screen.queryByRole("region", { name: "Code" })).toBeNull();
    act(() => {
      code().click();
    });
    expect(explorer().getAttribute("aria-pressed")).toBe("false");
    expect(hardware()).toBeNull();
    act(() => {
      code().click();
    });
    expect(code().getAttribute("aria-pressed")).toBe("false");
    expect(explorer().getAttribute("aria-pressed")).toBe("false");
    expect(screen.queryByRole("region", { name: "Code" })).toBeNull();
    expect(hardware()).toBeNull();
    session.dispose();
  });

  it("opens the first ROM with neither pane, pointing out the switches until put away", async () => {
    localStorage.clear();
    const session = await pausedOnFirstFrame();
    renderApp(session);
    expect(screen.getByRole("main").classList).toContain("workspace--alone");
    const tip = screen.getByRole("note", { name: "Tip" });
    expect(tip.textContent).toContain("You can show the code or the hardware while you play.");
    expect(
      screen.getByRole("button", { name: "Code" }).getAttribute("aria-describedby"),
      "the switches are described by it",
    ).toBe(tip.querySelector("p")?.id);
    act(() => {
      within(tip).getByRole("button", { name: "Got it" }).click();
    });
    expect(screen.queryByRole("note", { name: "Tip" })).toBeNull();

    cleanup();
    renderApp(session);
    expect(screen.queryByRole("note", { name: "Tip" }), "not on the next visit").toBeNull();
    expect(localStorage.getItem(LAYOUT_KEYS.romPanes), "nothing chosen yet").toBeNull();
    session.dispose();
  });

  it("puts the tip away for good once a switch is used", async () => {
    localStorage.clear();
    const session = await pausedOnFirstFrame();
    renderApp(session);
    showHardware();
    expect(screen.queryByRole("note", { name: "Tip" })).toBeNull();
    expect(localStorage.getItem(LAYOUT_KEYS.panesTip)).not.toBeNull();
    session.dispose();
  });

  it("remembers the panes apart for ROMs and for projects", async () => {
    localStorage.clear();
    localStorage.setItem(LAYOUT_KEYS.panesTip, "dismissed");
    const session = await pausedOnFirstFrame();
    const workbench = renderApp(session);
    const main = () => screen.getByRole("main");
    expect(main().classList, "a ROM, the first time").toContain("workspace--alone");
    showHardware();
    expect(localStorage.getItem(LAYOUT_KEYS.romPanes)).toBe("hardware");

    const build = openFromBar("Build");
    act(() => {
      within(build).getByRole("button", { name: "Tutorial project" }).click();
    });
    expect(
      await screen.findByRole("region", { name: "Code" }),
      "a project, the first time",
    ).toBeDefined();
    await waitFor(() => {
      expect(session.getState().program?.romName).toBe("hello.nes");
    });
    act(() => {
      screen.getByRole("button", { name: "Code", pressed: true }).click();
    });
    expect(main().classList).toContain("workspace--alone");
    expect(localStorage.getItem(LAYOUT_KEYS.projectPanes)).toBe("none");

    await act(() => workbench.close());
    await act(() =>
      session.open([opened("backdrop.nes", nromImage(BACKDROP_PROGRAM))]).then(() => undefined),
    );
    expect(main().classList, "as the last ROM was left").toContain("workspace--cabled");

    await act(() => workbench.resume());
    await waitFor(() => {
      expect(session.getState().program?.romName).toBe("hello.nes");
    });
    expect(main().classList, "as the last project was left").toContain("workspace--alone");
    session.dispose();
  });

  it("brings the code up for a new project, with the trace off", async () => {
    localStorage.setItem(LAYOUT_KEYS.projectPanes, "hardware");
    const session = await pausedOnFirstFrame();
    renderApp(session);
    const build = openFromBar("Build");
    act(() => {
      within(build).getByRole("button", { name: "New project" }).click();
    });
    expect(await screen.findByRole("tab", { name: "game.s", selected: true })).toBeDefined();
    expect(screen.getByRole("button", { name: "Trace" }).getAttribute("aria-pressed")).toBe(
      "false",
    );
    expect(localStorage.getItem(LAYOUT_KEYS.projectPanes)).toBe("code");
    session.dispose();
  });

  it("opens each game with the trace off, and keeps it through a project's rebuilds", async () => {
    const session = await pausedOnFirstFrame();
    const workbench = renderApp(session);
    const tape = () => screen.queryByRole("listbox", { name: "Bus cycles this frame" });
    showTrace();
    expect(tape()).not.toBeNull();

    await act(() =>
      session
        .open([
          opened("backdrop.nes", nromImage(BACKDROP_PROGRAM)),
          opened("backdrop.dbg", DEBUG_INFO),
          opened("backdrop.s", SOURCE),
        ])
        .then(() => undefined),
    );
    expect(screen.getByRole("region", { name: "Code" })).toBeDefined();
    expect(tape(), "another game opened").toBeNull();

    const build = openFromBar("Build");
    act(() => {
      within(build).getByRole("button", { name: "Tutorial project" }).click();
    });
    await waitFor(() => {
      expect(session.getState().program?.romName).toBe("hello.nes");
    });
    showTrace();
    const built = session.getState().program;
    await act(() => workbench.build());
    expect(session.getState().program, "built and run again").not.toBe(built);
    expect(
      screen.getByRole("button", { name: "Trace" }).getAttribute("aria-pressed"),
      "the same project",
    ).toBe("true");
    session.dispose();
  });

  it("closes the Play dialog when a game is chosen", () => {
    const session = new Session(wasm, new FakePlatform());
    renderApp(session);
    const play = openFromBar("Play");
    act(() => {
      within(play).getByRole("button", { name: "Play Gorlorn" }).click();
    });
    expect(screen.queryByRole("dialog", { name: "Play" })).toBeNull();
    session.dispose();
  });

  it("closes the Build dialog when a game made here is opened", () => {
    const session = new Session(wasm, new FakePlatform());
    renderApp(session);
    const build = openFromBar("Build");
    const games = within(build).getByRole("region", { name: "Cool Games" });
    act(() => {
      within(games).getByRole("button", { name: "Open Gorlorn" }).click();
    });
    expect(screen.queryByRole("dialog", { name: "Build" })).toBeNull();
    session.dispose();
  });

  it("stands the console at the right, cabled to the board's video jack", async () => {
    const session = await pausedOnFirstFrame();
    renderApp(session);
    const main = screen.getByRole("main");
    const consoleRegion = screen.getByRole("region", { name: "Console" });
    const cabled = () => main.querySelectorAll("[data-video-out], .video-cable--page").length;
    expect(main.lastElementChild, "the console comes last").toBe(consoleRegion);
    expect(follows(consoleRegion, screen.getByRole("region", { name: "Code" }))).toBe(true);
    expect(cabled(), "no board, so no cable").toBe(0);

    showHardware();
    expect(main.lastElementChild).toBe(consoleRegion);
    expect(follows(consoleRegion, screen.getByRole("region", { name: "Hardware" }))).toBe(true);
    expect(main.classList).toContain("workspace--cabled");
    expect(cabled(), "the board's end of the cable and the page's").toBe(2);
    expect(main.querySelector("[data-video-in]")?.closest("section")).toBe(consoleRegion);
    session.dispose();
  });

  it("shows the console alone when the code and the Hardware panel are off", async () => {
    localStorage.setItem(LAYOUT_KEYS.romPanes, "none");
    const session = await pausedOnFirstFrame();
    renderApp(session);
    const main = screen.getByRole("main");
    expect(
      within(main)
        .getAllByRole("region")
        .map((region) => region.getAttribute("aria-label")),
    ).toEqual(["Console"]);
    expect(main.classList).toContain("workspace--alone");
    session.dispose();
  });

  it("shows the trace alone, saying why, when the program has no source", async () => {
    const session = await pausedOnFirstFrame(true);
    renderApp(session);
    const code = screen.getByRole("region", { name: "Code" });
    expect(within(code).getByText(/^No source: open the ROM together with/)).toBeDefined();
    expect(within(code).queryByRole("button", { name: "Trace" })).toBeNull();
    expect(within(code).getByRole("listbox", { name: "Bus cycles this frame" })).toBeDefined();
    expect(code.querySelector(".cm-editor")).toBeNull();
    session.dispose();
  });

  it("opens the Instruction Library from the code, at an instruction pointed at", async () => {
    const session = await pausedOnFirstFrame();
    renderApp(session);
    const view = await editorView();
    scrolledTo.length = 0;
    act(() => {
      activateHover(view, SOURCE.indexOf("bpl"), 1);
    });
    const more = await screen.findByRole("button", { name: "Open in the Instruction Library ›" });
    act(() => {
      more.click();
    });
    expect(screen.getByRole("dialog", { name: "Instruction Library" })).toBeDefined();
    expect(scrolledTo.map((row) => row.querySelector("h4")?.textContent)).toEqual(["BPL"]);
    session.dispose();
  });

  it("lists the keys in a dialog", async () => {
    const session = await pausedOnFirstFrame();
    renderApp(session);
    expect(screen.queryByRole("dialog")).toBeNull();
    act(() => {
      screen.getByRole("button", { name: "Controls" }).click();
    });
    const dialog = screen.getByRole("dialog", { name: "Controls" });
    expect(
      within(dialog).getByRole("button", { name: "Select on the keyboard: Shift" }),
    ).toBeDefined();
    expect(
      within(dialog).getByRole("button", { name: "Run or pause on the keyboard: Space" }),
    ).toBeDefined();
    session.dispose();
  });

  it("shows how the program read the controllers, and selects a read", async () => {
    const platform = new FakePlatform();
    const session = new Session(wasm, platform);
    await session.open([opened("pads.nes", nromImage(padsProgram({ samples: false })))]);
    localStorage.setItem(LAYOUT_KEYS.controllers, "on");
    session.keyDown("KeyX");
    platform.refresh(0);
    session.pause();
    renderApp(session);

    const panel = showHardware();
    expect(
      within(panel).getByRole("button", { name: /^Controller 1: .*, holding A$/ }),
    ).toBeDefined();
    const reads = within(panel).getByRole("group", { name: "Player 1's reads" });
    const first = within(reads).getAllByRole("button", { name: "Read for A: 1, held" })[0];
    expect(first).toBeDefined();
    act(() => {
      first?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(first?.classList).toContain("xray__read--selected");
    expect(screen.getByRole("button", { name: /^Controller 1/ }).classList).toContain("pad--lit");
    expect(
      within(panel).getAllByRole("button", { name: "Read for B: 0, not held" }).length,
    ).toBeGreaterThan(0);
    session.dispose();
  });

  it("makes the picture as wide as it must be to fill the height it has", async () => {
    // Every element's inside is 400 pixels tall here, and the frame is 64
    // taller than its screen, for its edge and front panel.
    const frameHeight = vi
      .spyOn(HTMLElement.prototype, "offsetHeight", "get")
      .mockImplementation(function offsetHeight(this: HTMLElement) {
        return this.classList.contains("console__frame") ? 464 : 0;
      });
    const session = await pausedOnFirstFrame();
    renderApp(session);
    const region = screen.getByRole("region", { name: "Console" });
    // So the picture has 400 − 64 = 336 of the pane's 400, and is 336 × 256 / 240 wide.
    await waitFor(() => {
      expect(region.style.getPropertyValue("--fit-width")).toBe("358px");
    });
    session.dispose();
    frameHeight.mockRestore();
  });

  it("shows the picture on the whole screen, and says when the browser will not", async () => {
    Object.defineProperty(document, "fullscreenEnabled", { configurable: true, value: true });
    const requests: Element[] = [];
    let refuse = false;
    HTMLElement.prototype.requestFullscreen = function requestFullscreen(this: HTMLElement) {
      requests.push(this);
      return refuse ? Promise.reject(new Error("not now")) : Promise.resolve();
    };
    const session = await pausedOnFirstFrame();
    renderApp(session);
    const button = screen.getByRole("button", { name: "Full screen" });
    act(() => {
      button.click();
    });
    expect(requests).toHaveLength(1);
    expect(
      within(requests[0] as HTMLElement).getByRole("img", { name: /^The console's picture/ }),
    ).toBeDefined();

    refuse = true;
    act(() => {
      button.click();
    });
    expect(await screen.findByRole("alert")).toHaveProperty(
      "textContent",
      "Full screen is not available: not now",
    );
    session.dispose();
  });

  it("steps back from the console's keys and Backspace, and keeps and loads states", async () => {
    const session = await pausedOnFirstFrame(true);
    renderApp(session);
    const back = screen.getByRole("button", { name: "Step back" });
    const load = screen.getByRole("button", { name: "Load state" });
    expect(back).toHaveProperty("disabled", true);
    expect(load).toHaveProperty("disabled", true);

    act(() => {
      session.stepFrame();
      session.stepFrame();
      session.stepFrame();
    });
    expect(session.getState().snapshot?.frame).toBe(4);
    expect(screen.getByRole("status", { name: "Not running" })).toBeDefined();
    act(() => {
      back.click();
    });
    expect(session.getState().snapshot?.frame).toBe(3);
    act(() => {
      fireEvent.keyDown(window, { code: "Backspace" });
      fireEvent.keyDown(window, { code: "Backspace", repeat: true });
      fireEvent.keyUp(window, { code: "Backspace" });
    });
    expect(session.getState().snapshot?.frame).toBe(1);
    expect(back).toHaveProperty("disabled", true);

    await act(async () => {
      screen.getByRole("button", { name: "Save state" }).click();
      await Promise.resolve();
    });
    expect(load).toHaveProperty("disabled", false);
    act(() => {
      session.stepFrame();
    });
    await act(async () => {
      load.click();
      await Promise.resolve();
    });
    expect(session.getState().snapshot?.frame).toBe(1);

    // A second state, then the tray of both, newest first, to go back to the older.
    act(() => {
      session.stepFrame();
      session.stepFrame();
    });
    await act(async () => {
      screen.getByRole("button", { name: "Save state" }).click();
      await Promise.resolve();
    });
    const states = screen.getByRole("button", { name: "Saved states" });
    act(() => {
      states.click();
    });
    expect(states.getAttribute("aria-expanded")).toBe("true");
    const tray = screen.getByRole("list", { name: "Saved states, newest first" });
    const cards = within(tray).getAllByRole("button");
    expect(cards.map((card) => card.getAttribute("aria-label"))).toEqual([
      expect.stringMatching(/^Load the state saved .+, at frame 3$/),
      expect.stringMatching(/^Load the state saved .+, at frame 1$/),
    ]);
    expect(document.activeElement).toBe(cards[0]);
    act(() => {
      fireEvent.keyDown(tray, { key: "Escape" });
    });
    expect(screen.queryByRole("list", { name: "Saved states, newest first" })).toBeNull();
    expect(document.activeElement).toBe(states);

    act(() => {
      states.click();
    });
    await act(async () => {
      within(screen.getByRole("list", { name: "Saved states, newest first" }))
        .getAllByRole("button")[1]
        ?.click();
      await Promise.resolve();
    });
    expect(session.getState().snapshot?.frame).toBe(1);
    expect(screen.queryByRole("list", { name: "Saved states, newest first" })).toBeNull();
    session.dispose();
  });

  it("explains a picked pixel, layer by layer, naming the code that wrote it", async () => {
    const session = await pausedOnFirstFrame(true);
    renderApp(session);
    act(() => {
      session.stepFrame();
      session.stepFrame();
      session.stepFrame();
    });
    const provenance = () => screen.queryByRole("dialog", { name: "Pixel Provenance" });
    const pictureName = /^The console's picture: click a pixel/;
    expect(
      screen.queryByRole("img", { name: pictureName }),
      "no picking until the tool is on",
    ).toBeNull();

    // The tool is the bar's, with the Hardware panel hidden; it picks on the console's own screen.
    expect(screen.getByRole("button", { name: "Hardware", pressed: false })).toBeDefined();
    const toolOn = () => tool().getAttribute("aria-checked") === "true";
    const tool = () => {
      if (screen.queryByRole("menu", { name: "Tools" }) === null) {
        act(() => {
          screen.getByRole("button", { name: "Tools" }).click();
        });
      }
      return screen.getByRole("menuitemcheckbox", { name: "Pixel Provenance" });
    };
    const pick = () => {
      const item = tool();
      act(() => {
        item.click();
      });
    };
    pick();
    expect(toolOn()).toBe(true);
    const panel = provenance();
    if (panel === null) {
      throw new Error("Pixel Provenance's window did not open");
    }
    expect(
      within(panel).getByText(/^Click a pixel on the console's screen\./),
      "until a pixel is picked, it says how to pick one",
    ).toBeDefined();
    const picture = screen.getByRole("img", { name: pictureName });
    act(() => {
      fireEvent.keyDown(picture, { key: "ArrowRight" });
    });
    expect(session.getState().pixel).toEqual({ x: 129, y: 120 });
    expect(document.querySelector(".screen__marker")).not.toBeNull();
    const layers = within(panel).getByRole("list", {
      name: "The layers that decided the pixel, top down",
    });
    expect(
      within(layers)
        .getAllByRole("heading")
        .map((heading) => heading.textContent),
    ).toEqual(["Frame", "Sprites · OAM", "Palette", "Attributes", "Nametable", "Pattern · CHR"]);
    expect(
      within(layers).getByText("Pixel (129, 120) is $21, rendering is off: the backdrop."),
    ).toBeDefined();
    expect(within(layers).getByText("$3F00 holds $21: the backdrop colour.")).toBeDefined();
    expect(within(layers).getByText("Written by $8016")).toBeDefined();

    // While the game runs, the arrows are its pad's.
    act(() => {
      session.play();
    });
    act(() => {
      fireEvent.keyDown(picture, { key: "ArrowRight" });
    });
    expect(session.getState().pixel).toEqual({ x: 129, y: 120 });

    // Its cross closes it, forgets the pixel and turns the tool off.
    act(() => {
      within(panel).getByRole("button", { name: "Close Pixel Provenance" }).click();
    });
    expect(provenance()).toBeNull();
    expect(session.getState().pixel).toBeUndefined();
    expect(toolOn()).toBe(false);
    expect(screen.queryByRole("img", { name: pictureName })).toBeNull();

    // So does Escape, from anywhere in the window.
    pick();
    const reopened = provenance();
    if (reopened === null) {
      throw new Error("Pixel Provenance's window did not open again");
    }
    act(() => {
      fireEvent.keyDown(within(reopened).getByRole("heading", { name: "Pixel Provenance" }), {
        key: "Escape",
      });
    });
    expect(provenance()).toBeNull();
    expect(toolOn()).toBe(false);
    session.dispose();
  });

  it("moves the Pixel Provenance window with the arrow keys on its title bar", async () => {
    const session = await pausedOnFirstFrame();
    renderApp(session);
    act(() => {
      screen.getByRole("button", { name: "Tools" }).click();
    });
    act(() => {
      screen.getByRole("menuitemcheckbox", { name: "Pixel Provenance" }).click();
    });
    const toolWindow = screen.getByRole("dialog", { name: "Pixel Provenance" });
    const bar = within(toolWindow).getByTitle("Drag to move, or use the arrow keys");
    act(() => {
      fireEvent.keyDown(bar, { key: "ArrowDown" });
    });
    // jsdom lays nothing out: the window is at the corner, so it moves down
    // a step and is kept off the left edge.
    expect(toolWindow.style.getPropertyValue("--window-x")).toBe(`${String(EDGE)}px`);
    expect(toolWindow.style.getPropertyValue("--window-y")).toBe(`${String(STEP)}px`);
    session.dispose();
  });

  it("sets the volume from its key's fader, mutes at the bottom, and unmutes with M", async () => {
    const session = await pausedOnFirstFrame();
    renderApp(session);
    const key = screen.getByRole("button", { name: "Volume" });
    expect(screen.queryByRole("slider", { name: "Volume" })).toBeNull();

    act(() => {
      key.click();
    });
    const fader = screen.getByRole("slider", { name: "Volume" });
    expect(document.activeElement).toBe(fader);
    act(() => {
      fireEvent.change(fader, { target: { value: "0.25" } });
    });
    expect(session.getState().volume).toBe(0.25);

    act(() => {
      fireEvent.change(fader, { target: { value: "0" } });
    });
    expect(session.getState()).toMatchObject({ volume: 0.25, muted: true });
    expect(key.getAttribute("aria-label")).toBe("Volume, muted");

    act(() => {
      fireEvent.keyDown(fader, { key: "Escape" });
    });
    expect(screen.queryByRole("slider", { name: "Volume" })).toBeNull();
    expect(document.activeElement).toBe(key);

    act(() => {
      fireEvent.keyDown(window, { code: "KeyM" });
    });
    expect(session.getState()).toMatchObject({ volume: 0.25, muted: false });
    act(() => {
      key.click();
    });
    expect(screen.getByRole("slider", { name: "Volume" })).toHaveProperty("value", "0.25");
    session.dispose();
  });
});
