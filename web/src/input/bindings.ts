import { isAction, type Action } from "./actions";
import {
  axisControl,
  buttonControl,
  sameControl,
  type Control,
  type ControlBinding,
} from "./gamepad";

/**
 * The two control schemes: which key does which action, and which control
 * of a gamepad does. Each player plays the console through one device (see
 * `players.ts`); the emulator's own actions work from every device.
 */
export interface Bindings {
  /** Keys by `KeyboardEvent.code`, the key's position, so layouts do not move them. */
  readonly keyboard: ReadonlyMap<string, Action>;
  /**
   * One scheme for every pad, by the W3C standard gamepad's numbering. Pads
   * the browser does not know number their controls their own way, and are
   * set up by pressing the controls themselves.
   */
  readonly controller: readonly ControlBinding[];
}

/**
 * Keys that cannot be bound, as the page uses them: they move between its
 * controls, close a dialog, or leave a binding unset.
 */
export const RESERVED_KEYS: ReadonlySet<string> = new Set(["Escape", "Tab", "Delete"]);

/**
 * The console on the arrows, X, Z, Enter and Shift; the emulator on Space,
 * Backspace, M, minus and equals, and F2 and F4 (function keys browsers
 * leave alone, unlike F5, which reloads the page).
 */
export const DEFAULT_KEYBOARD: ReadonlyMap<string, Action> = new Map<string, Action>([
  ["ArrowUp", "Up"],
  ["ArrowDown", "Down"],
  ["ArrowLeft", "Left"],
  ["ArrowRight", "Right"],
  ["KeyX", "A"],
  ["KeyZ", "B"],
  ["Enter", "Start"],
  ["ShiftLeft", "Select"],
  ["ShiftRight", "Select"],
  ["Space", "Pause"],
  ["Backspace", "Rewind"],
  ["Minus", "Slower"],
  ["Equal", "Faster"],
  ["F2", "SaveState"],
  ["F4", "LoadState"],
  ["KeyM", "Mute"],
]);

/**
 * The standard gamepad's buttons with the face buttons in the NES's
 * positions (A on the right, B at the bottom), the left stick as a second
 * D-pad, the bumpers on the saved state (right saves, left loads) and the
 * triggers on the speed (left slower, right faster).
 */
export const DEFAULT_CONTROLLER: readonly ControlBinding[] = [
  { control: buttonControl(1), action: "A" },
  { control: buttonControl(0), action: "B" },
  { control: buttonControl(8), action: "Select" },
  { control: buttonControl(9), action: "Start" },
  { control: buttonControl(12), action: "Up" },
  { control: axisControl(1, -1), action: "Up" },
  { control: buttonControl(13), action: "Down" },
  { control: axisControl(1, 1), action: "Down" },
  { control: buttonControl(14), action: "Left" },
  { control: axisControl(0, -1), action: "Left" },
  { control: buttonControl(15), action: "Right" },
  { control: axisControl(0, 1), action: "Right" },
  { control: buttonControl(5), action: "SaveState" },
  { control: buttonControl(4), action: "LoadState" },
  { control: buttonControl(6), action: "Slower" },
  { control: buttonControl(7), action: "Faster" },
];

export const DEFAULT_BINDINGS: Bindings = {
  keyboard: DEFAULT_KEYBOARD,
  controller: DEFAULT_CONTROLLER,
};

/** The keys that do `action`, by `KeyboardEvent.code`. */
export function keysFor(bindings: Bindings, action: Action): string[] {
  return [...bindings.keyboard].filter(([, bound]) => bound === action).map(([code]) => code);
}

/** The pad controls that do `action`. */
export function controlsFor(bindings: Bindings, action: Action): Control[] {
  return bindings.controller
    .filter((bound) => bound.action === action)
    .map((bound) => bound.control);
}

/**
 * `bindings` with `code` as the only key that does `action`. The key stops
 * doing whatever it did before. Undefined for a reserved key.
 */
export function bindKey(bindings: Bindings, code: string, action: Action): Bindings | undefined {
  if (RESERVED_KEYS.has(code)) {
    return undefined;
  }
  const keyboard = new Map(
    [...bindings.keyboard].filter(([bound, did]) => bound !== code && did !== action),
  );
  keyboard.set(code, action);
  return { ...bindings, keyboard };
}

/**
 * `bindings` with `control` as the only pad control that does `action`. The
 * control stops doing whatever it did before.
 */
export function bindControl(bindings: Bindings, control: Control, action: Action): Bindings {
  const controller = bindings.controller.filter(
    (bound) => bound.action !== action && !sameControl(bound.control, control),
  );
  return { ...bindings, controller: [...controller, { control, action }] };
}

/** `bindings` with no key doing `action`, so it can be left unset. */
export function unbindKeys(bindings: Bindings, action: Action): Bindings {
  return {
    ...bindings,
    keyboard: new Map([...bindings.keyboard].filter(([, did]) => did !== action)),
  };
}

/** `bindings` with no pad control doing `action`. */
export function unbindControls(bindings: Bindings, action: Action): Bindings {
  return {
    ...bindings,
    controller: bindings.controller.filter((bound) => bound.action !== action),
  };
}

/** The stored form: actions by name, so they can be renamed or added without losing anyone's setup. */
interface StoredBindings {
  readonly keyboard: readonly (readonly [string, Action])[];
  readonly controller: readonly StoredControl[];
}

type StoredControl =
  readonly ["button", number, Action] | readonly ["axis", number, -1 | 1, Action];

export function serializeBindings(bindings: Bindings): string {
  const stored: StoredBindings = {
    keyboard: [...bindings.keyboard],
    controller: bindings.controller.map(({ control, action }): StoredControl =>
      control.kind === "button"
        ? ["button", control.index, action]
        : ["axis", control.index, control.direction, action],
    ),
  };
  return JSON.stringify(stored);
}

function isIndex(value: unknown): value is number {
  return Number.isInteger(value) && typeof value === "number" && value >= 0;
}

/** `value`'s items, if it is an array. */
function items(value: unknown): readonly unknown[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const list: unknown[] = value;
  return list;
}

function parseKey(entry: unknown): [string, Action] | undefined {
  const fields = items(entry);
  if (fields?.length !== 2) {
    return undefined;
  }
  const [code, action] = fields;
  return typeof code === "string" && !RESERVED_KEYS.has(code) && isAction(action)
    ? [code, action]
    : undefined;
}

function parseControl(entry: unknown): ControlBinding | undefined {
  const fields = items(entry) ?? [];
  const [kind, index] = fields;
  if (kind === "button" && fields.length === 3 && isIndex(index)) {
    const action = fields[2];
    return isAction(action) ? { control: buttonControl(index), action } : undefined;
  }
  if (kind === "axis" && fields.length === 4 && isIndex(index)) {
    const [, , direction, action] = fields;
    return (direction === -1 || direction === 1) && isAction(action)
      ? { control: axisControl(index, direction), action }
      : undefined;
  }
  return undefined;
}

/**
 * The bindings as {@link serializeBindings} wrote them. Entries it could not
 * have written are dropped; with nothing usable, the defaults apply.
 */
export function parseBindings(stored: string | null): Bindings {
  if (stored === null) {
    return DEFAULT_BINDINGS;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(stored);
  } catch {
    return DEFAULT_BINDINGS;
  }
  if (
    typeof parsed !== "object" ||
    parsed === null ||
    !("keyboard" in parsed && "controller" in parsed)
  ) {
    return DEFAULT_BINDINGS;
  }
  const keyboard = items(parsed.keyboard);
  const controller = items(parsed.controller);
  if (keyboard === undefined || controller === undefined) {
    return DEFAULT_BINDINGS;
  }
  return {
    keyboard: new Map(keyboard.map(parseKey).filter((entry) => entry !== undefined)),
    controller: controller.map(parseControl).filter((entry) => entry !== undefined),
  };
}
