import { type RefObject, useId } from "react";
import { placeTooltip } from "../views/tooltip-place";

interface ConfirmDialogProps {
  /** The dialog, which the asking control opens with `showModal()`. */
  readonly dialogRef: RefObject<HTMLDialogElement | null>;
  /** The question. */
  readonly title: string;
  /** What happens if the answer is yes. */
  readonly text: string;
  /** The answer that changes nothing. */
  readonly keep: string;
  /** The answer that goes ahead. */
  readonly confirm: string;
  readonly onConfirm: () => void;
  /** Whether it is opened by `askAbove`, standing over the control that asked. */
  readonly anchored?: boolean;
}

/**
 * Opens an anchored ConfirmDialog just above `anchor` (below if there is no
 * room), so its answers are a short move from the control that asked.
 */
export function askAbove(dialog: HTMLDialogElement | null, anchor: HTMLElement | null): void {
  if (dialog === null || anchor === null) {
    return;
  }
  dialog.showModal();
  const { left, top } = placeTooltip(
    anchor.getBoundingClientRect(),
    dialog.getBoundingClientRect(),
    { width: window.innerWidth, height: window.innerHeight },
    "above",
  );
  dialog.style.setProperty("--dialog-left", `${String(left)}px`);
  dialog.style.setProperty("--dialog-top", `${String(top)}px`);
}

/**
 * A question asked before something that cannot be undone, in the middle
 * of the window, or over the control that asked when `anchored`. The safe
 * answer comes first, so it is the one focused and Enter does no harm;
 * Escape is the safe answer too.
 */
export function ConfirmDialog({
  dialogRef,
  title,
  text,
  keep,
  confirm,
  onConfirm,
  anchored = false,
}: ConfirmDialogProps) {
  const titleId = useId();

  return (
    <dialog
      ref={dialogRef}
      className={anchored ? "dialog dialog--anchored" : "dialog"}
      aria-labelledby={titleId}
    >
      <h2 id={titleId}>{title}</h2>
      <p className="dialog__text">{text}</p>
      <div className="dialog__answer">
        <button
          type="button"
          onClick={() => {
            dialogRef.current?.close();
          }}
        >
          {keep}
        </button>
        <button
          type="button"
          className="button--primary"
          onClick={() => {
            dialogRef.current?.close();
            onConfirm();
          }}
        >
          {confirm}
        </button>
      </div>
    </dialog>
  );
}
