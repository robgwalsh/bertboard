/** Opening a library's games in the app. */
import type { OpenedFile } from "../files";
import type { Session } from "../session";
import type { Workbench } from "../workbench";

/** What the library needs of the app to play a game. */
export interface GameRunner {
  /**
   * Opens files as if the user had dropped them. Resolves with the SHA-256
   * of the ROM it started, or undefined if it started none: a ROM that does
   * not run, or a project that does not build, leaves the old game running.
   */
  open(files: readonly OpenedFile[]): Promise<string | undefined>;
  /** Brings back the running game's saved state `id`. */
  loadState(id: number): Promise<void>;
}

/** The app's runner: the workbench opens the files, and the session runs them. */
export function gameRunner(session: Session, workbench: Workbench): GameRunner {
  return {
    async open(files) {
      const before = session.getState().program;
      await workbench.open(files);
      const { program } = session.getState();
      return program === before ? undefined : program?.key;
    },
    loadState: (id) => session.loadState(id),
  };
}
