import { useCallback, useEffect, useRef, useState } from "react";

/** How long the pointer must be still before the full screen picture's controls hide. */
export const STILL_MS = 1500;

/** Whether the pointer is over something and has moved there lately, and the handlers that say so. */
export interface Stirred {
  readonly stirred: boolean;
  /** For `pointermove`: the pointer moved, so it is stirred for `STILL_MS` more. */
  readonly stir: () => void;
  /** For `pointerleave`: the pointer is gone, so it is still at once. */
  readonly settle: () => void;
}

/**
 * Whether the pointer has moved over an element in the last `STILL_MS`
 * and not left it since: how the full screen picture shows its controls
 * only while the mouse is in use.
 */
export function useStirred(): Stirred {
  const [stirred, setStirred] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout>>(undefined);

  const settle = useCallback(() => {
    clearTimeout(timerRef.current);
    setStirred(false);
  }, []);
  const stir = useCallback(() => {
    clearTimeout(timerRef.current);
    setStirred(true);
    timerRef.current = setTimeout(() => {
      setStirred(false);
    }, STILL_MS);
  }, []);
  useEffect(
    () => () => {
      clearTimeout(timerRef.current);
    },
    [],
  );

  return { stirred, stir, settle };
}
