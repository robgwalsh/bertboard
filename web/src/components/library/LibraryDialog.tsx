import type { ComponentProps } from "react";
import { PageDialog } from "../PageDialog";
import { BoardLibrary } from "./BoardLibrary";

type LibraryDialogProps = ComponentProps<typeof BoardLibrary> & {
  readonly onClose: () => void;
};

/** The Board Library as a dialog over most of the screen. */
export function LibraryDialog({ onClose, ...library }: LibraryDialogProps) {
  return (
    <PageDialog
      label="Board Library"
      closeLabel="Close the Board Library"
      size="page"
      onClose={onClose}
    >
      <BoardLibrary {...library} />
    </PageDialog>
  );
}
