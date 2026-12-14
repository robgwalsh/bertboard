import type { CSSProperties, ReactNode } from "react";
import { createPortal } from "react-dom";

interface PartDockProps {
  readonly id: string;
  /** The colour of the part explained, if it has one. */
  readonly tone: string | undefined;
  /** What can be done from here, at its foot. */
  readonly hint: string;
  /** Lets go of the part it is kept on, if it is kept on one. */
  readonly onRelease: (() => void) | undefined;
  readonly children: ReactNode;
}

/**
 * The parts' explanations as a panel down the right of the window, where
 * the Hardware panel has the page to itself. It is always there, so nothing
 * comes and goes as the pointer crosses the drawing, and the page is laid
 * out beside it (`.part-dock` in the stylesheet), so it covers nothing. It
 * is drawn outside the page's containers, so it is as high as the window.
 */
export function PartDock({ id, tone, hint, onRelease, children }: PartDockProps) {
  return createPortal(
    <aside
      id={id}
      aria-label="About this part"
      className="part-dock"
      style={tone === undefined ? undefined : ({ "--part-tone": tone } as CSSProperties)}
    >
      <div className="part-dock__about">{children}</div>
      <footer className="part-dock__foot">
        {onRelease === undefined ? (
          hint
        ) : (
          <button type="button" onClick={onRelease}>
            Kept here · let go
          </button>
        )}
      </footer>
    </aside>,
    document.body,
  );
}
