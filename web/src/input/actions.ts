import { BUTTON_NAMES, Button, isButtonName, type ButtonName } from "./buttons";

/**
 * What a key or pad control can do besides play a console button: the
 * emulator's own controls. Rewind runs backwards while held; the rest act
 * once per press.
 */
export const META_ACTIONS = [
  "Pause",
  "Rewind",
  "Slower",
  "Faster",
  "SaveState",
  "LoadState",
  "Mute",
] as const;

export type MetaAction = (typeof META_ACTIONS)[number];

/** A console button, by name, or one of the emulator's own controls. */
export type Action = ButtonName | MetaAction;

/** Every action, the console's buttons first, as the controls list them. */
export const ACTIONS: readonly Action[] = [...BUTTON_NAMES, ...META_ACTIONS];

const META_LABELS: Readonly<Record<MetaAction, string>> = {
  Pause: "Run or pause",
  Rewind: "Rewind (hold)",
  Slower: "Slower",
  Faster: "Faster",
  SaveState: "Save state",
  LoadState: "Load state",
  Mute: "Mute",
};

/** An action's name for people: a button's own name, or what the control does. */
export function actionLabel(action: Action): string {
  return isButtonName(action) ? action : META_LABELS[action];
}

export function isMetaAction(value: unknown): value is MetaAction {
  return typeof value === "string" && META_ACTIONS.some((name) => name === value);
}

export function isAction(value: unknown): value is Action {
  return isButtonName(value) || isMetaAction(value);
}

/** The console buttons among `actions`, as the bitmask the emulator reads. */
export function buttonBits(actions: Iterable<Action>): number {
  let buttons = 0;
  for (const action of actions) {
    if (isButtonName(action)) {
      buttons |= Button[action];
    }
  }
  return buttons;
}
