import type { PadState } from "./gamepad";

/** A player: the controller plugged into port 1 (`$4016`) or port 2 (`$4017`). */
export type Player = 1 | 2;

export const PLAYERS: readonly Player[] = [1, 2];

/** The device a player plays the console with. */
export type Device =
  | { readonly kind: "keyboard" }
  | { readonly kind: "pad"; readonly index: number }
  | { readonly kind: "none" };

export const KEYBOARD: Device = { kind: "keyboard" };
export const NO_DEVICE: Device = { kind: "none" };

/** Each player's device. */
export type Devices = Readonly<Record<Player, Device>>;

/** A connected gamepad, as the controls list it. */
export interface PadInfo {
  /** Its slot in `navigator.getGamepads()`. */
  readonly index: number;
  readonly id: string;
  /** Whether the browser knows its buttons' layout, so the controller scheme's names fit it. */
  readonly standard: boolean;
}

export function sameDevice(one: Device, other: Device): boolean {
  return (
    one.kind === other.kind &&
    (one.kind !== "pad" || (other.kind === "pad" && one.index === other.index))
  );
}

/** The gamepads connected, in slot order. */
export function connectedPads(pads: readonly (PadState | null)[]): PadInfo[] {
  return pads
    .filter((pad) => pad !== null)
    .map((pad) => ({ index: pad.index, id: pad.id, standard: pad.mapping === "standard" }));
}

/**
 * Each player's device. A player the user chose for keeps the choice;
 * the others take the connected pads nobody has, in slot order, then the
 * keyboard if nobody has it, then nothing. So with no pad player 1 plays
 * on the keyboard; with one, player 1 on the pad and player 2 on the
 * keyboard; with two, each on a pad.
 */
export function assignDevices(pads: readonly PadInfo[], choices: Partial<Devices>): Devices {
  const taken = PLAYERS.flatMap((player) => choices[player] ?? []);
  const free = [...pads.map((pad): Device => ({ kind: "pad", index: pad.index })), KEYBOARD].filter(
    (device) => !taken.some((chosen) => sameDevice(chosen, device)),
  );
  const assign = (player: Player) => choices[player] ?? free.shift() ?? NO_DEVICE;
  return { 1: assign(1), 2: assign(2) };
}

/**
 * `choices` once the user picks `device` for `player`, with the devices as
 * they are now, `devices`. A device the other player has goes to them in
 * exchange for the one `player` had, so no two players share one.
 */
export function chooseDevice(
  choices: Partial<Devices>,
  devices: Devices,
  player: Player,
  device: Device,
): Partial<Devices> {
  const other: Player = player === 1 ? 2 : 1;
  const chosen = { ...choices, [player]: device };
  return device.kind !== "none" && sameDevice(devices[other], device)
    ? { ...chosen, [other]: devices[player] }
    : chosen;
}

/** `choices` without those of pads no longer in `pads`. */
export function keepConnected(
  choices: Partial<Devices>,
  pads: readonly PadInfo[],
): Partial<Devices> {
  const kept: Partial<Record<Player, Device>> = {};
  for (const player of PLAYERS) {
    const device = choices[player];
    if (
      device !== undefined &&
      (device.kind !== "pad" || pads.some((pad) => pad.index === device.index))
    ) {
      kept[player] = device;
    }
  }
  return kept;
}
