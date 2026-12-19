import type { CSSProperties, ReactNode } from "react";
import { createPortal } from "react-dom";
import { LAYOUT_KEYS, useSwitch } from "../use-layout";

interface PartDockProps {
  readonly id: string;
  /** The part number of what it explains, which it shows down its rail while folded. */
  readonly part: string;
  /** The colour of the part explained, if it has one. */
  readonly tone: string | undefined;
  /** Lets go of the part it is kept on, if it is kept on one. */
  readonly onRelease: (() => void) | undefined;
  readonly children: ReactNode;
}

/** The dock's colour, the part's tone, for its edge and tab. */
function toneStyle(tone: string | undefined): CSSProperties | undefined {
  return tone === undefined ? undefined : ({ "--part-tone": tone } as CSSProperties);
}

/**
 * The parts' explanations as a panel down the window's right, on the home
 * page and beside a game alike (the console's picture then between the
 * board and it): drawn outside the page's containers so it is as high as
 * the window, with the page laid out beside it (`.part-dock` in the
 * stylesheet), so it covers nothing. It is always there, so nothing comes
 * and goes as the pointer crosses the drawing. While a part is kept in it,
 * its foot lets it go. It folds away to a rail that still names the part
 * pointed at, and remembers whether it is folded.
 */
export function PartDock({ id, part, tone, onRelease, children }: PartDockProps) {
  const [folded, toggleFolded] = useSwitch(LAYOUT_KEYS.rightDockFolded, false);
  return createPortal(
    <aside
      id={id}
      aria-label="About this part"
      className={
        folded ? "part-dock part-dock--right part-dock--folded" : "part-dock part-dock--right"
      }
      style={toneStyle(tone)}
    >
      <button
        type="button"
        className="part-dock__fold"
        aria-expanded={!folded}
        aria-controls={`${id}-about`}
        aria-label="Explanations"
        title={folded ? "Show the explanations" : "Fold the explanations away"}
        onClick={toggleFolded}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d="M10 3 5 8l5 5" />
        </svg>
        {folded && <span className="part-dock__rail">{part}</span>}
      </button>
      <div id={`${id}-about`} className="part-dock__about" hidden={folded}>
        {children}
      </div>
      {onRelease !== undefined && !folded && (
        <footer className="part-dock__foot">
          <button type="button" onClick={onRelease}>
            Kept here · let go
          </button>
        </footer>
      )}
    </aside>,
    document.body,
  );
}
