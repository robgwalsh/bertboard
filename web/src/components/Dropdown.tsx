import {
  useCallback,
  useId,
  useLayoutEffect,
  useRef,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";

/** The gap kept between the panel's bottom and the edge of its bounds. */
const MARGIN = 8;

interface DropdownProps {
  readonly label: string;
  /** Its colour: amber for playing, cyan for building. */
  readonly tone: "play" | "build";
  /** The part of the page the panel must fit in: it grows down to this element's bottom and no further. */
  readonly bounds: RefObject<HTMLElement | null>;
  /** Whether the panel is open. Its owner decides, so other controls can open it too. */
  readonly open: boolean;
  /** Asks to open or close the panel: its button, a click outside, Escape, or an item done. */
  readonly onOpenChange: (open: boolean) => void;
  /** The panel's contents, given a way to close it once an item has done its work. */
  readonly children: (close: () => void) => ReactNode;
}

/**
 * One of the bar's big buttons, and the panel that opens beneath it. A
 * click outside or Escape closes it. The panel stays mounted while closed,
 * so a file input inside it still hears the browser's picker after an item
 * that opened the picker has closed the panel.
 */
export function Dropdown({ label, tone, bounds, open, onOpenChange, children }: DropdownProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const close = useCallback(() => {
    onOpenChange(false);
  }, [onOpenChange]);

  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!open || panel === null) {
      return;
    }
    // The panel's height is capped at the room left above the bounds' bottom.
    const measure = () => {
      const bottom = bounds.current?.getBoundingClientRect().bottom ?? window.innerHeight;
      const room = Math.max(0, bottom - panel.getBoundingClientRect().top - MARGIN);
      panel.style.setProperty("--room", `${String(room)}px`);
    };
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && rootRef.current?.contains(event.target) !== true) {
        onOpenChange(false);
      }
    };
    measure();
    window.addEventListener("resize", measure);
    document.addEventListener("pointerdown", outside);
    return () => {
      window.removeEventListener("resize", measure);
      document.removeEventListener("pointerdown", outside);
    };
  }, [open, bounds, onOpenChange]);

  const keyDown = (event: KeyboardEvent) => {
    if (open && event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onOpenChange(false);
      buttonRef.current?.focus();
    }
  };

  return (
    <div ref={rootRef} className={`dropdown dropdown--${tone}`} onKeyDown={keyDown}>
      <button
        ref={buttonRef}
        type="button"
        className="launch"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => {
          onOpenChange(!open);
        }}
      >
        {label}
        <svg className="launch__caret" viewBox="0 0 10 6" aria-hidden="true">
          <path d="M1 1l4 4 4-4" />
        </svg>
      </button>
      <div
        ref={panelRef}
        id={panelId}
        className="dropdown__panel"
        role="region"
        aria-label={label}
        hidden={!open}
      >
        {children(close)}
      </div>
    </div>
  );
}

interface MenuItemProps {
  readonly title: string;
  /** A line under the title saying what it does; the item's description, not its name. */
  readonly detail: string;
  readonly onClick: () => void;
}

/** A row of a dropdown's panel: a title, and a line saying what it does. */
export function MenuItem({ title, detail, onClick }: MenuItemProps) {
  const titleId = useId();
  const detailId = useId();
  return (
    <button
      type="button"
      className="menu-item"
      aria-labelledby={titleId}
      aria-describedby={detailId}
      onClick={onClick}
    >
      <span id={titleId} className="menu-item__title">
        {title}
      </span>
      <span id={detailId} className="menu-item__detail">
        {detail}
      </span>
    </button>
  );
}
