import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { ChipPlan } from "../../views/dies/chip-plan";
import { steady } from "../../views/dies/words";
import { FIT, fittedScale, viewOnto, type Size, type View } from "../../views/pan-zoom";

/** The furthest in an opened chip can be zoomed, from the whole of its package. */
export const CHIP_FURTHEST = 40;

/** CSS pixels to a unit of a drawing not yet measured: about what a chip close up on a usual screen has. */
const USUAL_SCALE = 0.5;

/** The size of `ref`'s element, in CSS pixels, as it changes; undefined until it is known. */
function useSize(ref: RefObject<Element | null>): Size | undefined {
  const [size, setSize] = useState<Size>();
  useEffect(() => {
    const element = ref.current;
    if (element === null) {
      return;
    }
    const observer = new ResizeObserver(([entry]) => {
      const box = entry?.contentRect;
      if (box !== undefined && box.width > 0 && box.height > 0) {
        setSize({ width: box.width, height: box.height });
      }
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [ref]);
  return size;
}

/** How an opened chip is viewed. */
export interface OpenedView {
  /** For the element the drawing fills. */
  readonly frameRef: RefObject<HTMLDivElement | null>;
  readonly view: View;
  readonly onView: (view: View) => void;
  /** Whether it is close up on the die, as it opens, however the drawing is resized. */
  readonly home: boolean;
  readonly goHome: () => void;
  /** About how many CSS pixels a unit of the drawing takes: steady while a zoom goes on. */
  readonly px: number;
}

/**
 * An opened chip's view: close up on its die until it is zoomed or panned,
 * and again when asked. Until the drawing is measured it is the whole chip.
 */
export function useOpenedView(plan: ChipPlan): OpenedView {
  const frameRef = useRef<HTMLDivElement>(null);
  const place = useSize(frameRef);
  const [chosen, setChosen] = useState<View>();
  const view =
    chosen ?? (place === undefined ? FIT : viewOnto(place, plan, plan.home, CHIP_FURTHEST));
  const goHome = useCallback(() => {
    setChosen(undefined);
  }, []);
  return {
    frameRef,
    view,
    onView: setChosen,
    home: chosen === undefined && place !== undefined,
    goHome,
    px: place === undefined ? USUAL_SCALE : steady(fittedScale(place, plan) * view.scale),
  };
}
