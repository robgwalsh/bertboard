import { type MouseEvent, useRef } from "react";

/**
 * Whether a mouse event fell on the backdrop: on the dialog itself but
 * outside its box, as the backdrop belongs to the dialog element.
 */
function onBackdrop(event: MouseEvent<HTMLDialogElement>): boolean {
  const box = event.currentTarget.getBoundingClientRect();
  return (
    event.target === event.currentTarget &&
    (event.clientX < box.left ||
      event.clientX > box.right ||
      event.clientY < box.top ||
      event.clientY > box.bottom)
  );
}

/** What a modal dialog must handle to be put away by a press on its backdrop. */
interface BackdropHandlers {
  readonly onMouseDown: (event: MouseEvent<HTMLDialogElement>) => void;
  readonly onClick: (event: MouseEvent<HTMLDialogElement>) => void;
}

/**
 * Handlers that call `onPress` with the dialog at a press on its backdrop.
 * The press must start there too, so a drag from inside the dialog that is
 * let go outside it does nothing.
 */
export function useBackdropPress(onPress: (dialog: HTMLDialogElement) => void): BackdropHandlers {
  const pressedRef = useRef(false);
  return {
    onMouseDown: (event) => {
      pressedRef.current = onBackdrop(event);
    },
    onClick: (event) => {
      if (pressedRef.current && onBackdrop(event)) {
        onPress(event.currentTarget);
      }
      pressedRef.current = false;
    },
  };
}
