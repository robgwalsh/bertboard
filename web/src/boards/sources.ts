/**
 * Pages and parts that several board entries share.
 */

import type { DiagramChip, Reference } from "./types";

/** The NESdev wiki, which most entries cite page by page. */
export const NESDEV = "https://www.nesdev.org/wiki/";

export const REF_CIC: Reference = {
  label: "NESdev Wiki: CIC lockout chip",
  url: `${NESDEV}CIC_lockout_chip`,
};

/** The lockout key on Nintendo's NES boards. */
export const CIC_CHIP: DiagramChip = {
  kind: "cic",
  label: "CIC",
  size: "",
  note: "The lockout key (10NES) that answers the lock chip inside a front-loading NES. Famicom versions of the board have none: the Famicom has no lockout chip.",
};
