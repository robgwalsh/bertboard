import { useLayoutEffect, useRef, type RefObject } from "react";
import type { ZoomView } from "../../views/hardware-zoom";
import type { Box } from "../../views/tooltip-place";
import type { Chip } from "../../views/xray-model";
import { flightTo, momentOf, type Moment } from "../../views/zoom-flight";
import { prepare } from "./metals";

/** A move between the board and a part of it, under way. */
export interface Move {
  /** What is being left: an opened part, or undefined for the board. */
  readonly leaving: ZoomView | undefined;
  /** Where what is being left was on the page, so that it stays there whatever comes with the new view. */
  readonly place: Box;
  /** The part of the board it is to or from. */
  readonly chip: Chip;
}

/** How long a flight takes, and how long it waits for the part's drawing to be ready. */
const FLIGHT_MS = 800;
const PATIENCE_MS = 600;
/** How many moments of a flight are worked out: the browser fills in between them. */
const MOMENTS = 30;

/** Whether moves are to be shown: not where the reader has asked for less motion, nor where there is nothing to show them with. */
export function showsMoves(): boolean {
  return (
    "animate" in Element.prototype && !window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
const nextFrame = () =>
  new Promise<void>((done) => {
    requestAnimationFrame(() => {
      done();
    });
  });

/** The part itself in a scene: its package on the board, or its package or die opened. */
function bodyIn(scene: Element, chip: Chip): Element {
  return (
    scene.querySelector("[data-zoom-body]") ??
    scene.querySelector(`[data-chip="${chip}"] > rect`) ??
    scene.querySelector(`[data-chip="${chip}"]`) ??
    scene
  );
}

/**
 * Shows `move` as one movement of a camera between the board's scene and
 * the part's, then says it has landed. Only whole pictures of the scenes are moved, which the
 * browser can do without drawing them again, and not before the one being
 * gone to has been drawn, hidden.
 */
export function useZoomFlight(
  boardRef: RefObject<HTMLElement | null>,
  partRef: RefObject<HTMLElement | null>,
  move: Move | undefined,
  onLanded: () => void,
): void {
  const landedRef = useRef(onLanded);
  useLayoutEffect(() => {
    landedRef.current = onLanded;
  });

  useLayoutEffect(() => {
    const board = boardRef.current;
    const part = partRef.current;
    if (move === undefined || board === null || part === null) {
      return;
    }
    const opening = move.leaving === undefined;
    const [left, coming] = opening ? [board, part] : [part, board];
    const within = coming.parentElement?.getBoundingClientRect() ?? move.place;
    Object.assign(left.style, {
      position: "absolute",
      left: `${String(move.place.left - within.left)}px`,
      top: `${String(move.place.top - within.top)}px`,
      width: `${String(move.place.width)}px`,
      height: `${String(move.place.height)}px`,
    });
    // All but clear, not clear: a browser does not draw what cannot be seen.
    coming.style.opacity = "0.001";

    let called = false;
    const running: Animation[] = [];
    const fly = async () => {
      await Promise.race([prepare(move.chip), wait(PATIENCE_MS)]);
      await nextFrame();
      await nextFrame();
      if (called) {
        return;
      }
      const flight = flightTo(
        bodyIn(board, move.chip).getBoundingClientRect(),
        bodyIn(part, move.chip).getBoundingClientRect(),
      );
      const ground = part.querySelector("[data-zoom-ground]");
      const times = Array.from({ length: MOMENTS + 1 }, (_, step) => step / MOMENTS);
      const moments = times.map((time) => momentOf(flight, opening ? time : 1 - time));
      const animate = (scene: Element, frame: (moment: Moment) => Keyframe) => {
        running.push(
          scene.animate(moments.map(frame), {
            duration: FLIGHT_MS,
            fill: "both",
            easing: "linear",
          }),
        );
      };
      for (const scene of [board, part]) {
        const at = scene.getBoundingClientRect();
        scene.style.transformOrigin = `${String(flight.x - at.left)}px ${String(flight.y - at.top)}px`;
      }
      animate(part, (moment) => ({
        transform: `scale(${String(moment.part)})`,
        opacity: moment.partOpacity,
      }));
      // A package brings the board it is on with it, which covers the one left; a bare die does not.
      animate(board, (moment) => ({
        transform: `scale(${String(moment.board)})`,
        opacity: ground === null ? 1 - moment.covered : 1,
      }));
      if (ground !== null) {
        animate(ground, (moment) => ({ opacity: moment.covered }));
      }
      await Promise.all(running.map((animation) => animation.finished));
    };
    fly()
      .catch(() => {
        // Called off, or the browser would not show it: the new view is there all the same.
      })
      .finally(() => {
        if (!called) {
          landedRef.current();
        }
      });
    return () => {
      called = true;
      for (const animation of running) {
        animation.cancel();
      }
      // A move called off leaves the board where it was.
      for (const scene of [board, part]) {
        scene.removeAttribute("style");
      }
    };
  }, [boardRef, partRef, move]);
}
