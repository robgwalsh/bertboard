import { activeControl, copyPad, isPressed, type Control, type PadState } from "./gamepad";

/** How long a pad must hold still to be at rest. */
export const SETTLE_MS = 100;

/** How far an axis must move not to be still; sticks tremble at rest. */
const TREMOR = 0.1;

/** What is known of a pad between polls. */
interface Watched {
  /** The pad at rest, which a press is a change from. */
  readonly resting: PadState;
  /** The control last heard, until it is let go and the pad is at rest again. */
  readonly heard: Control | undefined;
  /** The pad where it last came to hold still, and when it did. */
  readonly still: PadState;
  readonly stillSince: number;
}

/**
 * Hears which control the user presses, on any pad, one press after another.
 * Each press counts once, however long it is held: the pad must be let go
 * and come to rest before its next counts. A stick springing back, or a
 * trigger falling to a rest at -1 that the browser first reported as 0, is
 * part of the press before and not a new one.
 */
export class ControlListener {
  /** Each pad heard so far, by index. */
  readonly #pads = new Map<number, Watched>();

  /** Listens to `pads`, as they are now, for what is pressed from here on. */
  constructor(pads: readonly PadState[]) {
    for (const pad of pads) {
      this.#meet(pad, -Infinity);
    }
  }

  /** The control newly pressed on `pad`, read at `now` in milliseconds. */
  poll(pad: PadState, now: number): Control | undefined {
    const before = this.#pads.get(pad.index);
    if (before === undefined) {
      this.#meet(pad, now);
      return undefined;
    }
    const holding = before.heard !== undefined && isPressed(pad, before.heard);
    const { still, stillSince } =
      holding || moved(before.still, pad) ? { still: copyPad(pad), stillSince: now } : before;
    const atRest = now - stillSince >= SETTLE_MS;
    const heard =
      before.heard === undefined
        ? activeControl(pad, before.resting)
        : atRest
          ? undefined
          : before.heard;
    this.#pads.set(pad.index, {
      resting: atRest && heard === undefined ? copyPad(pad) : withoutReleased(before.resting, pad),
      heard,
      still,
      stillSince,
    });
    return before.heard === undefined ? heard : undefined;
  }

  #meet(pad: PadState, now: number): void {
    const resting = copyPad(pad);
    this.#pads.set(pad.index, { resting, heard: undefined, still: resting, stillSince: now });
  }
}

function moved(from: PadState, pad: PadState): boolean {
  return (
    pad.buttons.some(({ pressed }, index) => pressed !== (from.buttons[index]?.pressed ?? false)) ||
    pad.axes.some((value, index) => Math.abs(value - (from.axes[index] ?? 0)) >= TREMOR)
  );
}

/**
 * `resting` with the buttons let go since no longer held, so one that was
 * down when the listening began counts as soon as it is pressed again. An
 * axis has to come to rest first: one on its way through 0 may be a trigger
 * that rests at -1.
 */
function withoutReleased(resting: PadState, pad: PadState): PadState {
  return {
    ...resting,
    buttons: resting.buttons.map(({ pressed }, index) => ({
      pressed: pressed && pad.buttons[index]?.pressed === true,
    })),
  };
}
