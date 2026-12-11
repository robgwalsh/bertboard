import { createContext, use, useSyncExternalStore } from "react";
import type { Session, SessionState } from "../session";

export const SessionContext = createContext<Session | undefined>(undefined);

/** The session the app runs. */
export function useSession(): Session {
  const session = use(SessionContext);
  if (session === undefined) {
    throw new Error("useSession needs a SessionContext provider");
  }
  return session;
}

/** The session's state, re-rendering whenever it changes. */
export function useSessionState(): SessionState {
  const session = useSession();
  return useSyncExternalStore(session.subscribe, session.getState);
}
