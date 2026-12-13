import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ACTION_GROUPS, actionLabel, type Action, type ActionGroup } from "../input/actions";
import { RESERVED_KEYS, controlsFor, keysFor, type Bindings } from "../input/bindings";
import { ControlListener } from "../input/control-listener";
import { anyActive, controlLabel, copyPad, type PadState } from "../input/gamepad";
import { keyLabel } from "../input/keyboard";
import {
  KEYBOARD,
  NO_DEVICE,
  PLAYERS,
  type Device,
  type PadInfo,
  type Player,
} from "../input/players";
import { useSession, useSessionState } from "./session-context";
import { useBackdropPress } from "./use-backdrop-press";

/** Every action, in the order Set keyboard and Set gamepad go through them. */
const EVERY_ACTION = ACTION_GROUPS.flatMap((group) => group.actions);

/** What is bound: an action's keys, or its gamepad controls. */
type Scheme = "keyboard" | "gamepad";

/**
 * The binding the user is choosing a key or control for, and the ones to
 * choose after it: none for a binding clicked, the rest of the actions for
 * Set keyboard and Set gamepad.
 */
type Capture = {
  readonly action: Action;
  readonly next: readonly Action[];
  /** How many bindings this goes through from its start to its end. */
  readonly total: number;
} & (
  | { readonly scheme: "keyboard" }
  | { readonly scheme: "gamepad"; readonly listener: ControlListener }
);

/** The capture of the binding after `capture`'s; undefined after the last. */
function following(capture: Capture): Capture | undefined {
  const [action, ...next] = capture.next;
  return action === undefined ? undefined : { ...capture, action, next };
}

function padName(pad: PadInfo): string {
  return `Gamepad ${String(pad.index + 1)}`;
}

/** A device as a `<select>` value. */
function deviceValue(device: Device): string {
  return device.kind === "pad" ? `pad:${String(device.index)}` : device.kind;
}

/** The device a `<select>` value from {@link deviceValue} names. */
function deviceOf(value: string): Device {
  if (value === "keyboard") {
    return KEYBOARD;
  }
  const index = Number(value.replace(/^pad:/, ""));
  return value.startsWith("pad:") && Number.isInteger(index) ? { kind: "pad", index } : NO_DEVICE;
}

function captureText(capture: Capture): string {
  const wanted =
    capture.scheme === "keyboard" ? "Press a key for" : "Press a control on any gamepad for";
  const action = actionLabel(capture.action);
  return capture.total === 1
    ? `${wanted} ${action}. Escape cancels.`
    : `${wanted} ${action}, ${String(capture.total - capture.next.length)} of ${String(capture.total)}. Escape stops.`;
}

interface PlayerDeviceProps {
  readonly player: Player;
  readonly device: Device;
  readonly pads: readonly PadInfo[];
  /** Whether a control of the player's pad is held, to tell pads apart. */
  readonly lit: boolean;
  readonly onChoose: (device: Device) => void;
}

/** The device a player plays with. */
function PlayerDevice({ player, device, pads, lit, onChoose }: PlayerDeviceProps) {
  const pad = device.kind === "pad" ? pads.find((info) => info.index === device.index) : undefined;
  return (
    <label className="controls__player" title={pad?.id}>
      {pad !== undefined && (
        <span className={lit ? "controls__light controls__light--on" : "controls__light"} />
      )}
      <span>Player {player}</span>
      <select
        aria-label={`Player ${String(player)} plays with`}
        value={deviceValue(device)}
        onChange={(event) => {
          onChoose(deviceOf(event.currentTarget.value));
        }}
      >
        <option value="keyboard">Keyboard</option>
        {pads.map((info) => (
          <option key={info.index} value={deviceValue({ kind: "pad", index: info.index })}>
            {padName(info)}
          </option>
        ))}
        <option value="none">Nothing</option>
      </select>
    </label>
  );
}

interface BindingProps {
  /** The binding's accessible name, which names what is bound. */
  readonly name: string;
  readonly choosing: boolean;
  readonly prompt: string;
  readonly disabled?: boolean;
  /** What is bound now: one chip for each key or control. */
  readonly chips: readonly ReactNode[];
  readonly onChoose: () => void;
  /** Leaves the action with nothing bound. */
  readonly onClear: () => void;
}

/** What is bound to an action: a click binds another, and Delete leaves it unset. */
function Binding({
  name,
  choosing,
  prompt,
  disabled = false,
  chips,
  onChoose,
  onClear,
}: BindingProps) {
  const ref = useRef<HTMLButtonElement>(null);
  // Set keyboard and Set gamepad move from binding to binding: the focus goes
  // along, which brings the one being chosen into view.
  useEffect(() => {
    if (choosing) {
      ref.current?.focus();
    }
  }, [choosing]);
  const unset = chips.length === 0 && !choosing;
  return (
    <button
      ref={ref}
      type="button"
      className={unset ? "controls__binding controls__binding--unset" : "controls__binding"}
      aria-pressed={choosing}
      aria-label={name}
      disabled={disabled}
      onClick={onChoose}
      onKeyDown={(event) => {
        if (event.code === "Delete" && !choosing) {
          onClear();
        }
      }}
    >
      {choosing ? prompt : unset ? "Not set" : chips}
    </button>
  );
}

interface GroupProps {
  readonly group: ActionGroup;
  readonly bindings: Bindings;
  readonly capture: Capture | undefined;
  readonly hasPads: boolean;
  readonly onChoose: (scheme: Scheme, action: Action) => void;
  readonly onClear: (scheme: Scheme, action: Action) => void;
}

/** A group's actions, each with its keys and its gamepad controls. */
function Group({ group, bindings, capture, hasPads, onChoose, onClear }: GroupProps) {
  return (
    <table className="controls__group">
      <thead>
        <tr>
          <th scope="col">{group.name}</th>
          <th scope="col">Keyboard</th>
          <th scope="col">Gamepad</th>
        </tr>
      </thead>
      <tbody>
        {group.actions.map((action) => {
          const label = actionLabel(action);
          // Both Shifts print as "Shift": name each label once.
          const keys = [...new Set(keysFor(bindings, action).map(keyLabel))];
          const controls = controlsFor(bindings, action).map((control) =>
            controlLabel(control, true),
          );
          return (
            <tr key={action}>
              <th scope="row">{label}</th>
              <td>
                <Binding
                  name={`${label} on the keyboard: ${keys.length === 0 ? "no key" : keys.join(" or ")}`}
                  choosing={capture?.scheme === "keyboard" && capture.action === action}
                  prompt="Press a key…"
                  chips={keys.map((key) => (
                    <kbd key={key}>{key}</kbd>
                  ))}
                  onChoose={() => {
                    onChoose("keyboard", action);
                  }}
                  onClear={() => {
                    onClear("keyboard", action);
                  }}
                />
              </td>
              <td>
                <Binding
                  name={`${label} on the gamepad: ${controls.length === 0 ? "nothing" : controls.join(" or ")}`}
                  choosing={capture?.scheme === "gamepad" && capture.action === action}
                  prompt="Press a control…"
                  disabled={!hasPads}
                  chips={controls.map((control) => (
                    <span key={control} className="controls__chip">
                      {control}
                    </span>
                  ))}
                  onChoose={() => {
                    onChoose("gamepad", action);
                  }}
                  onClear={() => {
                    onClear("gamepad", action);
                  }}
                />
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/**
 * The bar's Controls button, and its dialog: the device each player plays
 * with, then every action by group, in columns, with its key and its gamepad
 * control. Choosing a binding waits for the key or control to use instead;
 * Set keyboard and Set gamepad wait for one for every action in turn.
 */
export function ControlsDialog() {
  const session = useSession();
  const { bindings, pads, devices } = useSessionState();
  const dialogRef = useRef<HTMLDialogElement>(null);
  // The key last pressed for a binding, or to stop choosing, until it comes
  // up: holding it must not also work the button that has the focus, or
  // close the dialog.
  const takenKeyRef = useRef<string | undefined>(undefined);
  // Whether the press that ends in a click began on the backdrop, so a drag
  // from inside the dialog that is let go outside it does not close it.
  const backdrop = useBackdropPress((dialog) => {
    dialog.close();
  });
  const titleId = useId();
  const [open, setOpen] = useState(false);
  const [capture, setCapture] = useState<Capture | undefined>();
  const [notice, setNotice] = useState<string | undefined>();
  const [active, setActive] = useState<ReadonlySet<number>>(() => new Set());

  // While the dialog is open the pads only bind: pressing the control to
  // save states with must not save one.
  useEffect(() => {
    if (!open) {
      return undefined;
    }
    session.holdPads(true);
    return () => {
      session.holdPads(false);
    };
  }, [open, session]);

  // While the dialog is open, light the pads in use.
  useEffect(() => {
    if (!open) {
      return undefined;
    }
    const resting = new Map<number, PadState>();
    let handle = 0;
    const poll = () => {
      const lit = new Set<number>();
      for (const info of pads) {
        const pad = session.readPad(info.index);
        if (pad === undefined) {
          continue;
        }
        const rest = resting.get(info.index) ?? copyPad(pad);
        resting.set(info.index, rest);
        if (anyActive(pad, rest)) {
          lit.add(info.index);
        }
      }
      setActive((shown) =>
        lit.size === shown.size && [...lit].every((index) => shown.has(index)) ? shown : lit,
      );
      handle = requestAnimationFrame(poll);
    };
    handle = requestAnimationFrame(poll);
    return () => {
      cancelAnimationFrame(handle);
    };
  }, [open, pads, session]);

  // While a gamepad control is being chosen, take the one pressed.
  useEffect(() => {
    if (capture?.scheme !== "gamepad") {
      return undefined;
    }
    let handle = 0;
    const poll = (now: number) => {
      for (const info of pads) {
        const pad = session.readPad(info.index);
        const control = pad === undefined ? undefined : capture.listener.poll(pad, now);
        if (control !== undefined) {
          session.bindControl(control, capture.action);
          setCapture(following(capture));
          return;
        }
      }
      handle = requestAnimationFrame(poll);
    };
    handle = requestAnimationFrame(poll);
    return () => {
      cancelAnimationFrame(handle);
    };
  }, [pads, capture, session]);

  const clear = (scheme: Scheme, action: Action) => {
    if (scheme === "keyboard") {
      session.unbindKeys(action);
    } else {
      session.unbindControls(action);
    }
  };

  /** Goes on from `capture`'s binding to the next, if there is one. */
  const goOn = (from: Capture) => {
    setNotice(undefined);
    setCapture(following(from));
  };

  const leaveUnset = (from: Capture) => {
    clear(from.scheme, from.action);
    goOn(from);
  };

  const stop = () => {
    setNotice(undefined);
    setCapture(undefined);
  };

  /** Waits for a key or control for each of `actions` in turn. */
  const choose = (scheme: Scheme, actions: readonly Action[]) => {
    const [action, ...next] = actions;
    if (action === undefined) {
      return;
    }
    const binding = { action, next, total: actions.length };
    setNotice(undefined);
    setCapture(
      scheme === "keyboard"
        ? { ...binding, scheme }
        : {
            ...binding,
            scheme,
            listener: new ControlListener(
              pads.flatMap((info) => session.readPad(info.index) ?? []),
            ),
          },
    );
  };

  const keyDown = (event: KeyboardEvent<HTMLDialogElement>) => {
    if (event.repeat && event.code === takenKeyRef.current) {
      event.preventDefault();
      return;
    }
    if (capture === undefined) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat) {
      return;
    }
    takenKeyRef.current = event.code;
    if (event.code === "Escape") {
      stop();
    } else if (event.code === "Delete") {
      leaveUnset(capture);
    } else if (capture.scheme === "keyboard") {
      if (RESERVED_KEYS.has(event.code)) {
        setNotice(`${keyLabel(event.code)} is kept by the page. Choose another key.`);
      } else if (session.bindKey(event.code, capture.action)) {
        goOn(capture);
      }
    }
  };

  const keyUp = (event: KeyboardEvent<HTMLDialogElement>) => {
    if (event.code === takenKeyRef.current) {
      // Space works a button as it comes up.
      event.preventDefault();
      takenKeyRef.current = undefined;
    }
  };

  const padCount = pads.length === 1 ? "1 pad" : `${String(pads.length)} pads`;
  const unknown = pads.filter((pad) => !pad.standard);

  return (
    <>
      <button
        type="button"
        title={pads.length === 0 ? undefined : pads.map((pad) => pad.id).join("\n")}
        onClick={() => {
          setOpen(true);
          dialogRef.current?.showModal();
        }}
      >
        Controls
        {pads.length > 0 && <span className="controls__count"> · {padCount}</span>}
      </button>
      <dialog
        ref={dialogRef}
        className="dialog controls"
        aria-labelledby={titleId}
        data-own-keys
        onKeyDown={keyDown}
        onKeyUp={keyUp}
        onMouseDown={backdrop.onMouseDown}
        onClick={backdrop.onClick}
        onCancel={(event) => {
          if (capture !== undefined) {
            event.preventDefault();
            stop();
          }
        }}
        onClose={() => {
          setOpen(false);
          stop();
        }}
      >
        <div className="controls__head">
          <h2 id={titleId}>Controls</h2>
          <div className="controls__players" role="group" aria-label="Players">
            {PLAYERS.map((player) => {
              const device = devices[player];
              return (
                <PlayerDevice
                  key={player}
                  player={player}
                  device={device}
                  pads={pads}
                  lit={device.kind === "pad" && active.has(device.index)}
                  onChoose={(chosen) => {
                    session.setDevice(player, chosen);
                  }}
                />
              );
            })}
          </div>
          <button
            type="button"
            className="dialog__close"
            aria-label="Close the controls"
            title="Close (Escape, or click outside)"
            onClick={() => {
              dialogRef.current?.close();
            }}
          >
            <svg viewBox="0 0 10 10" aria-hidden="true">
              <path d="M2 2l6 6M8 2l-6 6" />
            </svg>
          </button>
        </div>

        <div className="controls__body">
          {pads.length === 0 && (
            <p className="controls__note">
              No gamepad found. Connect one and press a button on it: browsers only show a gamepad
              to a page once a button is pressed.
            </p>
          )}
          {unknown.length > 0 && (
            <p className="controls__note">
              The browser does not know the layout of {unknown.map(padName).join(" and ")}, so its
              controls are numbered, not named. Set gamepad goes through them all.
            </p>
          )}
          <div className="controls__groups">
            {ACTION_GROUPS.map((group) => (
              <Group
                key={group.name}
                group={group}
                bindings={bindings}
                capture={capture}
                hasPads={pads.length > 0}
                onChoose={(scheme, action) => {
                  choose(scheme, [action]);
                }}
                onClear={clear}
              />
            ))}
          </div>
        </div>

        <div className="controls__foot">
          <p
            className={
              capture === undefined ? "controls__status" : "controls__status controls__status--on"
            }
            role="status"
          >
            {notice ??
              (capture === undefined
                ? "Click a binding to change it. Delete leaves it unset."
                : captureText(capture))}
          </p>
          {capture === undefined ? (
            <>
              <button
                type="button"
                title="Press a key for every control, one after another"
                onClick={() => {
                  choose("keyboard", EVERY_ACTION);
                }}
              >
                Set keyboard
              </button>
              <button
                type="button"
                title={
                  pads.length === 0
                    ? "Connect a gamepad first"
                    : "Press a gamepad control for every control, one after another"
                }
                disabled={pads.length === 0}
                onClick={() => {
                  choose("gamepad", EVERY_ACTION);
                }}
              >
                Set gamepad
              </button>
              <button
                type="button"
                className="button--quiet"
                onClick={() => {
                  session.resetKeyboard();
                }}
              >
                Reset keyboard
              </button>
              <button
                type="button"
                className="button--quiet"
                onClick={() => {
                  session.resetController();
                }}
              >
                Reset gamepad
              </button>
            </>
          ) : (
            <>
              {capture.total > 1 && (
                <button
                  type="button"
                  title="Keep what is bound now, and go on to the next"
                  onClick={() => {
                    goOn(capture);
                  }}
                >
                  Skip
                </button>
              )}
              <button
                type="button"
                title="Bind nothing (Delete)"
                onClick={() => {
                  leaveUnset(capture);
                }}
              >
                Leave unset
              </button>
              <button type="button" title="Escape" onClick={stop}>
                {capture.total > 1 ? "Stop" : "Cancel"}
              </button>
            </>
          )}
        </div>
      </dialog>
    </>
  );
}
