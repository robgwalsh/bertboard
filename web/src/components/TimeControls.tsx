import { useRef } from "react";
import { SPEEDS, speedLabel, speedWords } from "../speed";
import { ConfirmDialog, askAbove } from "./ConfirmDialog";
import { ICONS, Key, hint } from "./panel";
import { SavedStates } from "./SavedStates";
import { useSession, useSessionState } from "./session-context";

/**
 * The console's time, as a front panel: rewind, step back, run or pause,
 * step a frame or an instruction; the speed, from rewind ×4 to fast
 * forward ×4; saving and loading a state; and the reset button, which
 * asks first.
 */
export function TimeControls() {
  const session = useSession();
  const { status, program, history, rewinding, speed, bindings } = useSessionState();
  const noGame = program === undefined;
  const running = status === "running";
  const resetRef = useRef<HTMLDialogElement>(null);
  const resetAnchorRef = useRef<HTMLDivElement>(null);

  return (
    <div className="time-controls">
      <div className="time-controls__group" role="group" aria-label="Time">
        <button
          type="button"
          className="key"
          aria-label="Rewind"
          aria-pressed={rewinding || speed < 0}
          title={hint("Hold to run backwards", bindings, "Rewind")}
          disabled={noGame}
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            session.startRewind();
          }}
          onPointerUp={() => {
            session.stopRewind();
          }}
          onPointerCancel={() => {
            session.stopRewind();
          }}
        >
          <span className="key__cap" aria-hidden="true">
            {ICONS.rewind}
          </span>
        </button>
        <Key
          name="Step back"
          icon="back"
          title="Go back a frame, running it again so every cycle is shown"
          disabled={noGame || running || history === 0}
          onClick={() => {
            session.stepBack();
          }}
        />
        <Key
          name={running ? "Pause" : "Run"}
          icon={running ? "pause" : "run"}
          title={hint(running ? "Pause" : "Run", bindings, "Pause")}
          tone="run"
          disabled={noGame}
          onClick={() => {
            if (running) {
              session.pause();
            } else {
              session.play();
            }
          }}
        />
        <Key
          name="Step frame"
          icon="frame"
          title="Run to the end of the next frame"
          disabled={noGame || running}
          onClick={() => {
            session.stepFrame();
          }}
        />
        <Key
          name="Step instruction"
          icon="instruction"
          title="Run one instruction"
          disabled={noGame || running}
          onClick={() => {
            session.stepInstruction();
          }}
        />
      </div>
      <div className="speed" role="group" aria-label="Speed">
        <Key
          name="Slower"
          icon="slower"
          title={hint("A step slower, down to rewinding at 4×", bindings, "Slower")}
          disabled={noGame || speed === SPEEDS[0]}
          onClick={() => {
            session.slower();
          }}
        />
        <output
          className={speed === 1 ? "speed__window" : "speed__window speed__window--on"}
          aria-label={`Speed: ${speedWords(speed)}`}
        >
          {speedLabel(speed)}
        </output>
        <Key
          name="Faster"
          icon="faster"
          title={hint("A step faster, up to fast forward at 4×", bindings, "Faster")}
          disabled={noGame || speed === SPEEDS[SPEEDS.length - 1]}
          onClick={() => {
            session.faster();
          }}
        />
      </div>
      <SavedStates key={program?.id} />
      <div ref={resetAnchorRef} className="reset">
        <Key
          name="Reset"
          text="Reset"
          title="The console's reset button: the game starts again, keeping its memory"
          tone="reset"
          disabled={noGame}
          onClick={() => {
            askAbove(resetRef.current, resetAnchorRef.current);
          }}
        />
        <ConfirmDialog
          dialogRef={resetRef}
          title="Reset the console?"
          text="The game starts again from the beginning, keeping its memory, as when the console's reset button is pressed."
          keep="Keep playing"
          confirm="Reset"
          onConfirm={() => {
            session.reset();
          }}
          anchored
        />
      </div>
    </div>
  );
}

/** The frame rate, small, beside the keys: a dash while nothing runs. */
export function FrameRate() {
  const { status, fps } = useSessionState();
  const running = status === "running";

  return (
    <output
      className="frame-rate"
      aria-label={running ? `${String(fps)} frames per second` : "Not running"}
    >
      <span className="frame-rate__value">{running ? fps : "–"}</span>
      <span className="frame-rate__unit">fps</span>
    </output>
  );
}
