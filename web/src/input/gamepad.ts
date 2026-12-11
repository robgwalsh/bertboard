import type { Action } from "./actions";

/** The parts of a `Gamepad` this reads, so tests can pass plain objects. */
export interface PadState {
  /** Its slot in `navigator.getGamepads()`, kept while it stays connected. */
  readonly index: number;
  /** The browser's name for the model, the same for every pad of that model. */
  readonly id: string;
  /** `standard` if the browser knows the W3C layout of its buttons. */
  readonly mapping: string;
  readonly buttons: readonly { readonly pressed: boolean }[];
  readonly axes: readonly number[];
}

/** A button of a gamepad, or one way of one of its axes. */
export type Control =
  | { readonly kind: "button"; readonly index: number }
  | { readonly kind: "axis"; readonly index: number; readonly direction: -1 | 1 };

/** Which control of a pad does which action. */
export interface ControlBinding {
  readonly control: Control;
  readonly action: Action;
}

/** How far an axis must lean to count as pressed. */
export const AXIS_THRESHOLD = 0.5;

/** The button numbered `index`. */
export function buttonControl(index: number): Control {
  return { kind: "button", index };
}

/** Axis `index` leaning towards `direction`. */
export function axisControl(index: number, direction: -1 | 1): Control {
  return { kind: "axis", index, direction };
}

export function sameControl(one: Control, other: Control): boolean {
  if (one.kind === "button") {
    return other.kind === "button" && one.index === other.index;
  }
  return other.kind === "axis" && one.index === other.index && one.direction === other.direction;
}

/**
 * A copy of what `pad` holds now. Some browsers update a `Gamepad` in place,
 * so one read earlier must be copied to compare with later.
 */
export function copyPad(pad: PadState): PadState {
  return {
    index: pad.index,
    id: pad.id,
    mapping: pad.mapping,
    buttons: pad.buttons.map(({ pressed }) => ({ pressed })),
    axes: [...pad.axes],
  };
}

/** Whether `control` is pressed on `pad`. */
export function isPressed(pad: PadState, control: Control): boolean {
  return control.kind === "button"
    ? pad.buttons[control.index]?.pressed === true
    : (pad.axes[control.index] ?? 0) * control.direction >= AXIS_THRESHOLD;
}

/** The actions `pad`'s held controls do through `scheme`. */
export function padActions(pad: PadState, scheme: readonly ControlBinding[]): Set<Action> {
  const held = new Set<Action>();
  for (const { control, action } of scheme) {
    if (isPressed(pad, control)) {
      held.add(action);
    }
  }
  return held;
}

/**
 * The actions each pad started and stopped doing between one poll and the
 * next, so an action done once per press (saving a state) is done once
 * however long the control is held.
 */
export class ActionEdges {
  /** What each pad held at its last poll, by pad index. */
  readonly #held = new Map<number, ReadonlySet<Action>>();

  /** Notes that the pad at `index` holds `now`, and returns what changed since its last poll. */
  update(
    index: number,
    now: ReadonlySet<Action>,
  ): { readonly pressed: Action[]; readonly released: Action[] } {
    const before = this.#held.get(index) ?? new Set<Action>();
    this.#held.set(index, now);
    return {
      pressed: [...now].filter((action) => !before.has(action)),
      released: [...before].filter((action) => !now.has(action)),
    };
  }

  /** Forgets the pads that are not in `connected`, by index. */
  keepOnly(connected: ReadonlySet<number>): void {
    for (const index of this.#held.keys()) {
      if (!connected.has(index)) {
        this.#held.delete(index);
      }
    }
  }
}

/** Whether any of the pad's buttons is down or any axis leans past its rest in `resting`. */
export function anyActive(pad: PadState, resting: PadState): boolean {
  return activeControl(pad, resting) !== undefined;
}

/**
 * The first control pressed on `pad` that was not already pressed in
 * `resting`, the same pad read earlier. Axes count only by leaving where
 * they rested: some triggers rest at -1, which is not a press.
 */
export function activeControl(pad: PadState, resting: PadState): Control | undefined {
  const pressed = pad.buttons.findIndex(
    (state, index) => state.pressed && resting.buttons[index]?.pressed !== true,
  );
  if (pressed !== -1) {
    return buttonControl(pressed);
  }
  for (const [index, value] of pad.axes.entries()) {
    const direction = value < 0 ? -1 : 1;
    const rest = (resting.axes[index] ?? 0) * direction;
    if (value * direction >= AXIS_THRESHOLD && rest < AXIS_THRESHOLD) {
      return axisControl(index, direction);
    }
  }
  return undefined;
}

/** The standard layout's buttons by index, named by place rather than by any maker's labels. */
const STANDARD_BUTTON_NAMES = [
  "Bottom face button",
  "Right face button",
  "Left face button",
  "Top face button",
  "Left bumper",
  "Right bumper",
  "Left trigger",
  "Right trigger",
  "Back",
  "Start",
  "Left stick press",
  "Right stick press",
  "D-pad up",
  "D-pad down",
  "D-pad left",
  "D-pad right",
  "Home",
];

const STANDARD_AXIS_NAMES = [
  ["Left stick left", "Left stick right"],
  ["Left stick up", "Left stick down"],
  ["Right stick left", "Right stick right"],
  ["Right stick up", "Right stick down"],
];

/**
 * A control's name. On a standard pad, by where it is; on any other, by
 * number, as the browser numbers it.
 */
export function controlLabel(control: Control, standard: boolean): string {
  if (control.kind === "button") {
    return (
      (standard ? STANDARD_BUTTON_NAMES[control.index] : undefined) ??
      `Button ${String(control.index)}`
    );
  }
  const named = standard
    ? STANDARD_AXIS_NAMES[control.index]?.[control.direction < 0 ? 0 : 1]
    : undefined;
  return named ?? `Axis ${String(control.index)} ${control.direction < 0 ? "−" : "+"}`;
}
