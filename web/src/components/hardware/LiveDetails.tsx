import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import type { PartTooltip } from "./use-part-tooltip";

/** The tooltip key of a unit of an opened part. */
export function unitKey(id: string): string {
  return `block:${id}`;
}

/**
 * What an opened part's view adds to the drawer explaining one of its
 * pieces: `details` of the piece the drawer is open on, by its key. It is
 * drawn by the view, not kept by the drawer, so it follows the console as it
 * runs.
 */
export function LiveDetails({
  tips,
  details,
}: {
  readonly tips: PartTooltip;
  readonly details: (key: string) => ReactNode;
}) {
  const { shown, slot } = tips;
  return shown !== undefined && slot !== null ? createPortal(details(shown), slot) : null;
}
