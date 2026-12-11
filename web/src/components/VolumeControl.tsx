import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Key, hint } from "./panel";
import { useSession, useSessionState } from "./session-context";
import { useOutsidePress } from "./use-outside-press";

/**
 * The console's sound: a key showing whether it is on, which opens a
 * volume fader above it. The fader at the bottom mutes, and raised again it
 * plays; the bound key (M) mutes and unmutes at the volume the fader left.
 */
export function VolumeControl() {
  const session = useSession();
  const { volume, muted, bindings } = useSessionState();
  const [open, setOpen] = useState(false);
  const faderId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // An open fader takes the focus, and closes at a press anywhere else.
  useEffect(() => {
    if (open) {
      inputRef.current?.focus();
    }
  }, [open]);
  useOutsidePress(
    open,
    rootRef,
    useCallback(() => {
      setOpen(false);
    }, []),
  );

  return (
    <div
      ref={rootRef}
      className="volume"
      onKeyDown={(event) => {
        if (open && event.key === "Escape") {
          setOpen(false);
          rootRef.current?.querySelector<HTMLElement>(`[aria-controls="${faderId}"]`)?.focus();
        }
      }}
    >
      <Key
        name={muted ? "Volume, muted" : "Volume"}
        icon={muted ? "muted" : "sound"}
        title={hint("Volume: all the way down mutes", bindings, "Mute")}
        expanded={open}
        controls={faderId}
        onClick={() => {
          setOpen(!open);
        }}
      />
      {open && (
        <div id={faderId} className="volume__fader">
          <input
            ref={inputRef}
            className="fader"
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={muted ? 0 : volume}
            aria-label="Volume"
            aria-valuetext={muted ? "Muted" : `${String(Math.round(volume * 100))}%`}
            onChange={(event) => {
              session.setVolume(event.currentTarget.valueAsNumber);
            }}
          />
        </div>
      )}
    </div>
  );
}
