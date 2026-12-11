import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { keepInside, nudged, type Point } from "../views/tool-window";
import { CloseButton } from "./CloseButton";

interface ToolWindowProps {
  /** The window's title, on its bar; it also names the window and its close button. */
  readonly title: string;
  /** A class for what the window holds. */
  readonly className?: string;
  readonly onClose: () => void;
  readonly children: ReactNode;
}

/**
 * A tool's window, floating over the page and leaving it usable: dragged
 * by its title bar, or moved with the arrow keys while the bar has focus,
 * and closed by its cross or Escape. It opens at the top right of the page,
 * where the stylesheet puts it, and is kept inside the viewport.
 * Rendered outside `.app__body`, whose containment would otherwise be what
 * it is fixed to.
 */
export function ToolWindow({ title, className, onClose, children }: ToolWindowProps) {
  const titleId = useId();
  const windowRef = useRef<HTMLElement>(null);
  // Where the user has put the window's top left corner, once they have.
  const [at, setAt] = useState<Point>();
  // While dragging, where the pointer holds the bar, from the window's corner.
  const gripRef = useRef<Point | undefined>(undefined);

  const place = useCallback((point: Point) => {
    const element = windowRef.current;
    if (element === null) {
      return;
    }
    setAt(
      keepInside(
        point,
        { width: element.offsetWidth, height: element.offsetHeight },
        { width: window.innerWidth, height: window.innerHeight },
      ),
    );
  }, []);

  // A smaller viewport brings the window back inside it.
  useEffect(() => {
    if (at === undefined) {
      return;
    }
    const resize = () => {
      place(at);
    };
    window.addEventListener("resize", resize);
    return () => {
      window.removeEventListener("resize", resize);
    };
  }, [at, place]);

  const corner = (): Point => {
    if (at !== undefined) {
      return at;
    }
    const box = windowRef.current?.getBoundingClientRect();
    return { x: box?.left ?? 0, y: box?.top ?? 0 };
  };

  const grab = (event: PointerEvent<HTMLElement>) => {
    if (event.button !== 0) {
      return;
    }
    const from = corner();
    gripRef.current = { x: event.clientX - from.x, y: event.clientY - from.y };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const drag = (event: PointerEvent<HTMLElement>) => {
    const held = gripRef.current;
    if (held !== undefined) {
      place({ x: event.clientX - held.x, y: event.clientY - held.y });
    }
  };
  const release = () => {
    gripRef.current = undefined;
  };
  const nudge = (event: KeyboardEvent<HTMLElement>) => {
    const next = nudged(corner(), event.key, event.shiftKey);
    if (next !== undefined) {
      event.preventDefault();
      place(next);
    }
  };
  const escape = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === "Escape" && !event.defaultPrevented) {
      event.preventDefault();
      onClose();
    }
  };

  const style =
    at === undefined
      ? undefined
      : ({
          "--window-x": `${String(at.x)}px`,
          "--window-y": `${String(at.y)}px`,
        } as CSSProperties);

  return (
    <section
      ref={windowRef}
      role="dialog"
      aria-labelledby={titleId}
      className={[
        "tool-window",
        at !== undefined && "tool-window--placed",
        className !== undefined && className,
      ]
        .filter((name) => name !== false)
        .join(" ")}
      style={style}
      onKeyDown={escape}
    >
      {/* The arrow keys move the window while its bar has focus, not the console. */}
      <div
        className="tool-window__bar"
        tabIndex={0}
        title="Drag to move, or use the arrow keys"
        data-own-keys
        onPointerDown={grab}
        onPointerMove={drag}
        onPointerUp={release}
        onPointerCancel={release}
        onKeyDown={nudge}
      >
        <h2 id={titleId}>{title}</h2>
      </div>
      <CloseButton label={`Close ${title}`} onClose={onClose} />
      <div className="tool-window__body">{children}</div>
    </section>
  );
}
