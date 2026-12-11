import { type RefObject, useEffect } from "react";

/**
 * While `active`, calls `onOutside` at a press anywhere outside `root`: how
 * the console's trays and pop-ups close.
 */
export function useOutsidePress(
  active: boolean,
  root: RefObject<HTMLElement | null>,
  onOutside: () => void,
): void {
  useEffect(() => {
    if (!active) {
      return;
    }
    const press = (event: PointerEvent) => {
      if (event.target instanceof Node && root.current?.contains(event.target) !== true) {
        onOutside();
      }
    };
    document.addEventListener("pointerdown", press);
    return () => {
      document.removeEventListener("pointerdown", press);
    };
  }, [active, root, onOutside]);
}
