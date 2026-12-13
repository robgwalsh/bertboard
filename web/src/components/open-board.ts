import { createContext, use } from "react";

/** Opens the Board Library at the board whose entry has this id. */
export type OpenBoard = (entry: string) => void;

export const OpenBoardContext = createContext<OpenBoard | undefined>(undefined);

/** What opens the Board Library at a board; undefined where the page has none to open. */
export function useOpenBoard(): OpenBoard | undefined {
  return use(OpenBoardContext);
}
