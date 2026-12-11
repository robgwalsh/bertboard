import { useCallback, useEffect, useId, useRef, useState } from "react";
import { KEPT_STATES, STATE_PICTURE_HEIGHT, STATE_PICTURE_WIDTH } from "../states";
import { stateAge } from "../views/state-age";
import { PixelCanvas } from "./hardware/PixelCanvas";
import { Key, hint } from "./panel";
import { useSession, useSessionState } from "./session-context";
import { useOutsidePress } from "./use-outside-press";

const NUMBER = new Intl.NumberFormat();

/**
 * The console's saved states: Save keeps the moment as the newest of the
 * game's last five, Load goes back to the newest, and States opens a tray
 * above them of every state kept, by its picture and age, to go back to any.
 */
export function SavedStates() {
  const session = useSession();
  const { program, savedStates, bindings } = useSessionState();
  // When the tray was opened, which the states' ages are counted to; undefined while it is closed.
  const [openedAt, setOpenedAt] = useState<number>();
  const trayId = useId();
  const groupRef = useRef<HTMLDivElement>(null);
  const firstRef = useRef<HTMLButtonElement>(null);
  const noGame = program === undefined;
  const none = savedStates.length === 0;
  const open = openedAt !== undefined && !noGame && !none;
  // Closes the tray from inside it, giving the focus back to the key that opened it.
  const close = () => {
    setOpenedAt(undefined);
    groupRef.current?.querySelector<HTMLElement>(`[aria-controls="${trayId}"]`)?.focus();
  };

  // An open tray takes the focus, and closes at a press anywhere else.
  useEffect(() => {
    if (open) {
      firstRef.current?.focus();
    }
  }, [open]);
  useOutsidePress(
    open,
    groupRef,
    useCallback(() => {
      setOpenedAt(undefined);
    }, []),
  );

  return (
    <div
      ref={groupRef}
      className="memory"
      role="group"
      aria-label="Saved states"
      onKeyDown={(event) => {
        if (open && event.key === "Escape") {
          close();
        }
      }}
    >
      <Key
        name="Save state"
        icon="save"
        title={hint(
          `Keep this moment; the last ${String(KEPT_STATES)} are kept for each game`,
          bindings,
          "SaveState",
        )}
        disabled={noGame}
        onClick={() => {
          void session.saveState();
        }}
      />
      <Key
        name="Load state"
        icon="load"
        title={hint("Go back to the newest moment kept for this game", bindings, "LoadState")}
        disabled={noGame || none}
        onClick={() => {
          void session.loadState();
        }}
      />
      <Key
        name="Saved states"
        icon="states"
        title="Choose one of the moments kept for this game"
        disabled={noGame || none}
        expanded={open}
        controls={trayId}
        onClick={() => {
          setOpenedAt(open ? undefined : Date.now());
        }}
      />
      {open && (
        <ol id={trayId} className="state-tray" aria-label="Saved states, newest first">
          {savedStates.map((state, index) => {
            const age = stateAge(state.savedAt, openedAt);
            const frame = state.frame === undefined ? undefined : NUMBER.format(state.frame);
            return (
              <li key={state.id}>
                <button
                  ref={index === 0 ? firstRef : undefined}
                  type="button"
                  className="state-card"
                  aria-label={`Load the state saved ${age}${frame === undefined ? "" : `, at frame ${frame}`}`}
                  onClick={() => {
                    close();
                    void session.loadState(state.id);
                  }}
                >
                  <span className="state-card__picture" aria-hidden="true">
                    {state.picture === undefined ? (
                      "No picture"
                    ) : (
                      <PixelCanvas
                        width={STATE_PICTURE_WIDTH}
                        height={STATE_PICTURE_HEIGHT}
                        pixels={state.picture}
                        label=""
                      />
                    )}
                  </span>
                  <span className="state-card__age">{age}</span>
                  {frame !== undefined && <span className="state-card__frame">frame {frame}</span>}
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
