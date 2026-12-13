/** Noticing when games are played, however they were opened. */
import type { Program, SessionState } from "../session";

/** What the log watches: the session. */
interface Watched {
  readonly subscribe: (listener: () => void) => () => void;
  readonly getState: () => Pick<SessionState, "program" | "status">;
}

export interface PlayLog {
  /** Reports the game running now, if one is: the page may be going away. */
  flush(): void;
  /** Stops watching. */
  stop(): void;
}

/**
 * Calls `played` with a ROM's SHA-256 as its game starts running, and again
 * as it stops (paused, closed, or replaced by another), so a long game was
 * last played when it was left, not when it was opened.
 */
export function logPlays(session: Watched, played: (rom: string) => void): PlayLog {
  let running: Program | undefined;
  const flush = () => {
    if (running !== undefined) {
      played(running.key);
    }
  };
  const check = () => {
    const { program, status } = session.getState();
    const now = status === "running" ? program : undefined;
    if (now !== running) {
      flush();
      running = now;
      flush();
    }
  };
  check();
  return { flush, stop: session.subscribe(check) };
}
