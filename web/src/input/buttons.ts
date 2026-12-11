/** Controller buttons, as the bits the emulator reads (`nes_core::Buttons`). */
export const Button = {
  A: 0b0000_0001,
  B: 0b0000_0010,
  Select: 0b0000_0100,
  Start: 0b0000_1000,
  Up: 0b0001_0000,
  Down: 0b0010_0000,
  Left: 0b0100_0000,
  Right: 0b1000_0000,
} as const;

export type Button = (typeof Button)[keyof typeof Button];

/** A button's name, such as `Start`. */
export type ButtonName = keyof typeof Button;

/** Every button, in the order the console reads them. */
export const BUTTON_NAMES: readonly ButtonName[] = [
  "A",
  "B",
  "Select",
  "Start",
  "Up",
  "Down",
  "Left",
  "Right",
];

const NAMES: Readonly<Record<Button, ButtonName>> = {
  [Button.A]: "A",
  [Button.B]: "B",
  [Button.Select]: "Select",
  [Button.Start]: "Start",
  [Button.Up]: "Up",
  [Button.Down]: "Down",
  [Button.Left]: "Left",
  [Button.Right]: "Right",
};

export function buttonName(button: Button): ButtonName {
  return NAMES[button];
}

export function isButtonName(value: unknown): value is ButtonName {
  return typeof value === "string" && BUTTON_NAMES.some((name) => name === value);
}

/**
 * Drops directions pressed together with their opposite. A real D-pad cannot
 * press both, and some games misbehave if they read it.
 */
export function withoutOpposites(buttons: number): number {
  let result = buttons;
  for (const [one, other] of [
    [Button.Up, Button.Down],
    [Button.Left, Button.Right],
  ] as const) {
    if ((buttons & one) !== 0 && (buttons & other) !== 0) {
      result &= ~(one | other);
    }
  }
  return result;
}
