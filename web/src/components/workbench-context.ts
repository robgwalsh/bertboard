import { createContext, use, useSyncExternalStore } from "react";
import type { Workbench, WorkbenchState } from "../workbench";

export const WorkbenchContext = createContext<Workbench | undefined>(undefined);

/** The workbench the app edits projects with. */
export function useWorkbench(): Workbench {
  const workbench = use(WorkbenchContext);
  if (workbench === undefined) {
    throw new Error("useWorkbench needs a WorkbenchContext provider");
  }
  return workbench;
}

/** The workbench's state, re-rendering whenever it changes. */
export function useWorkbenchState(): WorkbenchState {
  const workbench = useWorkbench();
  return useSyncExternalStore(workbench.subscribe, workbench.getState);
}
