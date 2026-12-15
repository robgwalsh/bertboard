import { createContext, use } from "react";

/**
 * The place in the bar, at its left above the Hardware panel, where the panel
 * shows its breadcrumb while a part is open: null until the bar is drawn, and
 * undefined where there is no bar, so the panel shows it over itself.
 */
export const CrumbsSlotContext = createContext<HTMLElement | null | undefined>(undefined);

/** The bar's place for the Hardware panel's breadcrumb (see `CrumbsSlotContext`). */
export function useCrumbsSlot(): HTMLElement | null | undefined {
  return use(CrumbsSlotContext);
}
