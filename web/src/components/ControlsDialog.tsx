import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import { META_ACTIONS, actionLabel, type Action } from "../input/actions";
import { RESERVED_KEYS, controlsFor, keysFor } from "../input/bindings";
import { BUTTON_NAMES } from "../input/buttons";
import { activeControl, anyActive, controlLabel, copyPad, type PadState } from "../input/gamepad";
import { keyLabel } from "../input/keyboard";
import { KEYBOARD, NO_DEVICE, PLAYERS, type Device, type PadInfo } from "../input/players";
import { useSession, useSessionState } from "./session-context";

/** The rows of the bindings table: the console's buttons, then the emulator's own controls. */
const GROUPS: readonly { readonly name: string; readonly actions: readonly Action[] }[] = [
  { name: "Console", actions: BUTTON_NAMES },
  { name: "Emulator", actions: META_ACTIONS },
];

/** The binding the user is choosing a key or control for. */
type Capture =
  | { readonly kind: "key"; readonly action: Action }
  | {
      readonly kind: "control";
      readonly action: Action;
      /** Each pad as it was when the choosing began, by index. */
      readonly resting: ReadonlyMap<number, PadState>;
    };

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
  const action = actionLabel(capture.action);
  return capture.kind === "key"
    ? `Press a key for ${action}. Escape cancels.`
    : `Press a control on any gamepad for ${action}. Escape cancels.`;
}

/**
 * Whether a mouse event fell on the backdrop: on the dialog itself but
 * outside its box, as the backdrop belongs to the dialog element.
 */
function onBackdrop(event: MouseEvent<HTMLDialogElement>): boolean {
  const box = event.currentTarget.getBoundingClientRect();
  return (
    event.target === event.currentTarget &&
    (event.clientX < box.left ||
      event.clientX > box.right ||
      event.clientY < box.top ||
      event.clientY > box.bottom)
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
  /** Leaves the action with nothing bound; offered only while something is. */
  readonly onClear: () => void;
}

/** A cell of the bindings table: what is bound, and a click to bind another. */
function Binding({
  name,
  choosing,
  prompt,
  disabled = false,
  chips,
  onChoose,
  onClear,
}: BindingProps) {
  return (
    <div className="controls__cell">
      <button
        type="button"
        className="controls__binding"
        aria-pressed={choosing}
        aria-label={name}
        disabled={disabled}
        onClick={onChoose}
      >
        {choosing ? prompt : chips.length === 0 ? "—" : chips}
      </button>
      {chips.length > 0 && (
        <button
          type="button"
          className="controls__clear"
          aria-label={`Clear ${name}`}
          title="Leave unset"
          onClick={onClear}
        >
          <svg viewBox="0 0 10 10" aria-hidden="true">
            <path d="M2 2l6 6M8 2l-6 6" />
          </svg>
        </button>
      )}
    </div>
  );
}

/**
 * The bar's Controls button, and its dialog: the device each player plays
 * with, then the two schemes side by side, the keyboard's and the gamepads',
 * each binding the console's buttons and the emulator's own controls.
 * Choosing a binding waits for the key or control to use instead.
 */
export function ControlsDialog() {
  const session = useSession();
  const { bindings, pads, devices } = useSessionState();
  const dialogRef = useRef<HTMLDialogElement>(null);
  // Whether the press that ends in a click began on the backdrop, so a drag
  // from inside the dialog that is let go outside it does not close it.
  const pressedBackdropRef = useRef(false);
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

  // While the dialog is open, watch the pads: to light the ones in use, and
  // to take the control pressed when one is being chosen.
  useEffect(() => {
    if (!open) {
      return undefined;
    }
    const resting = new Map<number, PadState>();
    let shown: ReadonlySet<number> = new Set();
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
        const before = capture?.kind === "control" ? capture.resting.get(info.index) : undefined;
        const control = before === undefined ? undefined : activeControl(pad, before);
        if (capture !== undefined && control !== undefined) {
          session.bindControl(control, capture.action);
          setCapture(undefined);
        }
      }
      if (lit.size !== shown.size || [...lit].some((index) => !shown.has(index))) {
        shown = lit;
        setActive(lit);
      }
      handle = requestAnimationFrame(poll);
    };
    handle = requestAnimationFrame(poll);
    return () => {
      cancelAnimationFrame(handle);
    };
  }, [open, pads, capture, session]);

  const keyDown = (event: KeyboardEvent<HTMLDialogElement>) => {
    if (capture === undefined) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (event.code === "Escape") {
      setCapture(undefined);
      return;
    }
    if (capture.kind !== "key") {
      return;
    }
    if (RESERVED_KEYS.has(event.code)) {
      setNotice(`${keyLabel(event.code)} is kept by the page. Choose another key.`);
    } else if (session.bindKey(event.code, capture.action)) {
      setCapture(undefined);
      setNotice(undefined);
    }
  };

  const choose = (next: Capture | undefined) => {
    setNotice(undefined);
    setCapture(next);
  };

  const chooseControl = (action: Action) => {
    const resting = new Map<number, PadState>();
    for (const info of pads) {
      const pad = session.readPad(info.index);
      if (pad !== undefined) {
        resting.set(info.index, copyPad(pad));
      }
    }
    choose({ kind: "control", action, resting });
  };

  const status = notice ?? (capture === undefined ? undefined : captureText(capture));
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
        onMouseDown={(event) => {
          pressedBackdropRef.current = onBackdrop(event);
        }}
        onClick={(event) => {
          if (pressedBackdropRef.current && onBackdrop(event)) {
            event.currentTarget.close();
          }
          pressedBackdropRef.current = false;
        }}
        onCancel={(event) => {
          if (capture !== undefined) {
            event.preventDefault();
            setCapture(undefined);
          }
        }}
        onClose={() => {
          setOpen(false);
          setCapture(undefined);
          setNotice(undefined);
        }}
      >
        <div className="dialog__head">
          <h2 id={titleId}>Controls</h2>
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

        <div className="controls__players" role="group" aria-label="Players">
          {PLAYERS.map((player) => {
            const device = devices[player];
            const pad =
              device.kind === "pad" ? pads.find((info) => info.index === device.index) : undefined;
            return (
              <div key={player} className="controls__player">
                <label className="controls__player-head">
                  <span>Player {player}</span>
                  <select
                    aria-label={`Player ${String(player)} plays with`}
                    value={deviceValue(device)}
                    onChange={(event) => {
                      session.setDevice(player, deviceOf(event.currentTarget.value));
                    }}
                  >
                    <option value="keyboard">Keyboard</option>
                    {pads.map((info) => (
                      <option
                        key={info.index}
                        value={deviceValue({ kind: "pad", index: info.index })}
                      >
                        {padName(info)}
                      </option>
                    ))}
                    <option value="none">Nothing</option>
                  </select>
                </label>
                <p className="controls__device">
                  {pad !== undefined && (
                    <span
                      className={
                        active.has(pad.index)
                          ? "controls__light controls__light--on"
                          : "controls__light"
                      }
                      aria-hidden
                    />
                  )}
                  <span className="controls__device-name">
                    {pad?.id ??
                      (device.kind === "keyboard" ? "The keyboard scheme" : "Not playing")}
                  </span>
                </p>
              </div>
            );
          })}
        </div>
        {pads.length === 0 && (
          <p className="dialog__text">
            No gamepad found. Connect one and press a button on it: browsers only show a gamepad to
            a page once a button is pressed.
          </p>
        )}
        {unknown.length > 0 && (
          <p className="dialog__text">
            The browser does not know the layout of {unknown.map(padName).join(" and ")}, so its
            controls are numbered, not named, and may need binding.
          </p>
        )}

        <p className="controls__status" role="status">
          {status ??
            "Click a binding, then press the key or control to use instead; × leaves it unset."}
        </p>
        <table className="controls__table">
          <thead>
            <tr>
              <th scope="col">Action</th>
              <th scope="col">Keyboard</th>
              <th scope="col">Controller</th>
            </tr>
          </thead>
          {GROUPS.map((group) => (
            <tbody key={group.name}>
              <tr>
                <th scope="rowgroup" colSpan={3} className="controls__group">
                  {group.name}
                </th>
              </tr>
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
                        choosing={capture?.kind === "key" && capture.action === action}
                        prompt="Press a key…"
                        chips={keys.map((key) => (
                          <kbd key={key}>{key}</kbd>
                        ))}
                        onChoose={() => {
                          choose({ kind: "key", action });
                        }}
                        onClear={() => {
                          choose(undefined);
                          session.unbindKeys(action);
                        }}
                      />
                    </td>
                    <td>
                      <Binding
                        name={`${label} on the controller: ${controls.length === 0 ? "nothing" : controls.join(" or ")}`}
                        choosing={capture?.kind === "control" && capture.action === action}
                        prompt="Press a control…"
                        disabled={pads.length === 0}
                        chips={controls.map((control) => (
                          <span key={control} className="controls__chip">
                            {control}
                          </span>
                        ))}
                        onChoose={() => {
                          chooseControl(action);
                        }}
                        onClear={() => {
                          choose(undefined);
                          session.unbindControls(action);
                        }}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          ))}
          <tfoot>
            <tr>
              <td />
              <td>
                <button
                  type="button"
                  className="button--quiet"
                  onClick={() => {
                    choose(undefined);
                    session.resetKeyboard();
                  }}
                >
                  Reset keyboard
                </button>
              </td>
              <td>
                <button
                  type="button"
                  className="button--quiet"
                  onClick={() => {
                    choose(undefined);
                    session.resetController();
                  }}
                >
                  Reset controller
                </button>
              </td>
            </tr>
          </tfoot>
        </table>
        <p className="dialog__text controls__fixed">
          Always: <kbd>Ctrl</kbd>+<kbd>Enter</kbd> builds and runs from the editor; <kbd>Tab</kbd>{" "}
          moves between controls; <kbd>Escape</kbd> closes this.
        </p>
      </dialog>
    </>
  );
}
