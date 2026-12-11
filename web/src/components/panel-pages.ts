import { createContext, use } from "react";
import type { SupportedBoard } from "../emulator";

/** Opens the Board Library at an entry, by its id, or at its list. */
export type OpenBoard = (entry: string | undefined) => void;

/** What is laid over the Hardware panel: the Board Library at an entry, or at its list. */
export interface PanelPage {
  readonly entry: string | undefined;
}

/**
 * The page that opens over the Hardware panel: the Board Library, with the
 * boards the emulator runs; whether it is open, and how to open and close
 * it. Undefined where the page has none to open.
 */
export interface PanelPages {
  readonly boards: readonly SupportedBoard[];
  /** The page open over the panel, if any. */
  readonly page: PanelPage | undefined;
  readonly openBoard: OpenBoard;
  readonly close: () => void;
}

export const PanelPagesContext = createContext<PanelPages | undefined>(undefined);

/** The pages that open over the Hardware panel, if the page has them. */
export function usePanelPages(): PanelPages | undefined {
  return use(PanelPagesContext);
}
