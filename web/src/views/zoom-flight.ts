/**
 * The camera's way between the board and a part of it opened. Both are
 * drawn at once and move as one: the part where it lies on the board and
 * its drawing opened are the same thing at two sizes, so there is one point
 * of the page that stays put, and both scenes grow or shrink about it, the
 * one always exactly as many times the other.
 */

import type { Box } from "./tooltip-place";

/** The camera's way from the board to a part: what it moves about, and how many times larger the part is at the end. */
export interface Flight {
  readonly x: number;
  readonly y: number;
  readonly times: number;
}

/** The least a flight grows a part: with none at all there is no point to move about. */
const LEAST = 1.05;

/** The flight that takes a part from `onBoard`, its place on the board, to `opened`, its place in its own drawing, both on the page. */
export function flightTo(onBoard: Box, opened: Box): Flight {
  const grown = opened.width / Math.max(onBoard.width, 1);
  const times = Math.abs(Math.log(grown)) < Math.log(LEAST) ? LEAST : grown;
  // The point that the part's middle moves straight away from.
  const still = (from: number, to: number) => (to - times * from) / (1 - times);
  return {
    x: still(onBoard.left + onBoard.width / 2, opened.left + opened.width / 2),
    y: still(onBoard.top + onBoard.height / 2, opened.top + opened.height / 2),
    times,
  };
}

/** How the scenes are drawn at one moment of a flight. */
export interface Moment {
  /** How many times its own size each scene is drawn. */
  readonly board: number;
  readonly part: number;
  /** How solid the part's scene is, over the board's. */
  readonly partOpacity: number;
  /** How far the board's scene has gone from view, from 0 to 1. */
  readonly covered: number;
}

/** `value` taken from 0 at `from` to 1 at `to`, smoothly at both ends. */
function ramp(value: number, from: number, to: number): number {
  const along = Math.min(Math.max((value - from) / (to - from), 0), 1);
  return along * along * (3 - 2 * along);
}

/** How far along its way the camera is at `time`, both from 0 to 1: it starts and stops gently. */
function eased(time: number): number {
  return time < 0.5 ? 4 * time ** 3 : 1 - (2 - 2 * time) ** 3 / 2;
}

/** The scenes at `time`, from 0 at the board to 1 at the part. */
export function momentOf({ times }: Flight, time: number): Moment {
  const along = eased(time);
  // Each step of the way grows things by the same proportion, as an approach does.
  return {
    board: times ** along,
    part: times ** (along - 1),
    partOpacity: ramp(along, 0.02, 0.35),
    covered: ramp(along, 0.3, 0.75),
  };
}
