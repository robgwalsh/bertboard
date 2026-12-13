import { type ReactNode, useEffect, useRef } from "react";
import { CloseButton } from "./CloseButton";
import { useBackdropPress } from "./use-backdrop-press";

interface PageDialogProps {
  readonly label: string;
  /** What its close button says. */
  readonly closeLabel: string;
  /** Over most of the screen (`page`), or only as big as what it holds (`card`). */
  readonly size: "page" | "card";
  readonly onClose: () => void;
  readonly children: ReactNode;
}

/**
 * A modal dialog laid over the page, open for as long as it is drawn:
 * Escape, the red cross and a click on the backdrop all ask `onClose` to
 * put it away. Keys pressed in it are its own, not the console's.
 */
export function PageDialog({ label, closeLabel, size, onClose, children }: PageDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog !== null && !dialog.open) {
      dialog.showModal();
    }
  }, []);
  // Closed before it is put away, so the browser gives the focus back to what opened it.
  const close = () => {
    dialogRef.current?.close();
    onClose();
  };
  const backdrop = useBackdropPress(close);

  return (
    <dialog
      ref={dialogRef}
      className={`page-dialog page-dialog--${size}`}
      aria-label={label}
      data-own-keys
      onClose={onClose}
      onMouseDown={backdrop.onMouseDown}
      onClick={backdrop.onClick}
    >
      <CloseButton label={closeLabel} onClose={close} />
      {children}
    </dialog>
  );
}
