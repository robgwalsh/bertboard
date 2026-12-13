import type { KeyboardEvent } from "react";
import { CIRCUITS } from "../../views/netlist/nes-cpu-07";
import { SIGNALS } from "../../views/netlist/signals";
import type { Tour } from "./BoardLights";

/**
 * The bar along the board's foot while a signal is followed: which signal,
 * the stop it is at and what happens there, and the keys to the stops either
 * side, which the arrow keys press too.
 */
export function SignalTour({
  tour,
  onTour,
  onClose,
}: {
  readonly tour: Tour;
  readonly onTour: (tour: Tour) => void;
  readonly onClose: () => void;
}) {
  const { signal, stop } = tour;
  const at = signal.stops[stop];
  const last = signal.stops.length - 1;
  const go = (to: number) => {
    if (to >= 0 && to <= last) {
      onTour({ signal, stop: to });
    }
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (step !== 0) {
      event.preventDefault();
      go(stop + step);
    }
  };
  return (
    <section
      className={`tour tone--${CIRCUITS[signal.circuit].tone}`}
      aria-label="Signal tour"
      data-own-keys
      onKeyDown={onKeyDown}
    >
      <div className="tour__row" role="group" aria-label="Signal to follow">
        {SIGNALS.map((each) => (
          <button
            key={each.name}
            type="button"
            className={`tour__key tone--${CIRCUITS[each.circuit].tone}`}
            aria-pressed={each === signal}
            onClick={() => {
              onTour({ signal: each, stop: 0 });
            }}
          >
            {each.name}
          </button>
        ))}
        <button
          type="button"
          className="tour__key tour__key--close"
          aria-label="Close the tour"
          onClick={onClose}
        >
          ×
        </button>
      </div>
      <div className="tour__stop" aria-live="polite">
        <p className="tour__title">{at?.title}</p>
        <p className="tour__text">{at?.text}</p>
      </div>
      <div className="tour__row">
        <button
          type="button"
          className="tour__key"
          disabled={stop === 0}
          onClick={() => {
            go(stop - 1);
          }}
        >
          Back
        </button>
        <button
          type="button"
          className="tour__key"
          disabled={stop === last}
          onClick={() => {
            go(stop + 1);
          }}
        >
          Next
        </button>
        <span className="tour__count">
          {stop + 1} of {last + 1}
        </span>
      </div>
    </section>
  );
}
