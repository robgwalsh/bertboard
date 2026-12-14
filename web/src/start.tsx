/**
 * The app proper: loads the emulator core, sets up the session, the
 * workbench and the library, and draws the page. `main.tsx` loads this
 * module with a dynamic import, so that a failure to load any of it can be
 * shown (see `boot/boot.ts`).
 */
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/600.css";
import "@fontsource/space-grotesk/500.css";
import "@fontsource/space-grotesk/700.css";
import "./styles.css";

import { StrictMode } from "react";
import ca65 from "../cc65/ca65.wasm?url";
import ld65 from "../cc65/ld65.wasm?url";
import { WorkerAssembler } from "./assembler/assembler";
import type { Starter } from "./boot/boot";
import { mount } from "./boot/mount";
import { browserPlatform } from "./browser-platform";
import { App } from "./components/App";
import { LibraryContext } from "./components/library-context";
import { SessionContext } from "./components/session-context";
import { WorkbenchContext } from "./components/workbench-context";
import { EmulatorModule } from "./emulator";
import { fetchBytes } from "./games/catalogue";
import { GAMES } from "./games/catalogue";
import { indexedDbLibraryStore } from "./library/browser-library";
import { logPlays } from "./library/play-log";
import { gameRunner } from "./library/runner";
import { Library } from "./library/store";
import { indexedDbStore } from "./project/browser-store";
import { Session } from "./session";
import { Workbench } from "./workbench";

/**
 * Starts the app in `root`.
 *
 * @param loadEmulator fetches and compiles the emulator core
 */
export function starter(
  loadEmulator: () => Promise<EmulatorModule> = () => EmulatorModule.load(),
): Starter {
  return async (root, fail) => {
    let module: EmulatorModule;
    try {
      module = await loadEmulator();
    } catch (error) {
      fail({
        title: "The emulator core could not be loaded",
        explanation:
          "The emulator runs as WebAssembly, which this browser could not fetch or compile. Reloading fetches it again; if it still fails, the browser may not support WebAssembly, or the server may not be sending the file.",
        error,
      });
      return;
    }
    const session = new Session(module, browserPlatform);
    const workbench = new Workbench(
      session,
      new WorkerAssembler({ ca65, ld65 }),
      indexedDbStore(indexedDB),
    );
    void workbench.restore();
    const library = new Library({
      games: GAMES,
      store: indexedDbLibraryStore(indexedDB),
      states: browserPlatform.states,
      runner: gameRunner(session, workbench),
      load: fetchBytes,
    });
    void library.load();
    const plays = logPlays(session, (rom) => {
      void library.played(rom);
    });
    const saveEverything = () => {
      plays.flush();
      void session.flushSave();
      void workbench.flushSave();
    };
    // A hidden page may be closed without warning: save first.
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") {
        saveEverything();
      }
    });
    mount(
      root,
      <StrictMode>
        <SessionContext value={session}>
          <WorkbenchContext value={workbench}>
            <LibraryContext value={library}>
              <App />
            </LibraryContext>
          </WorkbenchContext>
        </SessionContext>
      </StrictMode>,
      fail,
      saveEverything,
    );
  };
}
