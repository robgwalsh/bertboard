import {
  useCallback,
  useEffect,
  useId,
  useState,
  type ReactNode,
  type Ref,
  type SVGProps,
} from "react";
import type { PartInfo } from "../../views/hardware-parts";
import type { Box } from "../../views/tooltip-place";
import { Tooltip } from "../Tooltip";
import { PartDock } from "./PartDock";

/** A part's explanation, as its tooltip shows it, and `slot`, the place for what the part's view adds to it. */
export function PartDetails({
  info,
  slot,
}: {
  readonly info: PartInfo;
  readonly slot?: Ref<HTMLDivElement>;
}) {
  return (
    <>
      <p className="tooltip__tab">{info.part}</p>
      <div className="tooltip__drawer">
        <div className="tooltip__about">
          <p className="tooltip__name">{info.name}</p>
          {info.paragraphs.map((paragraph) =>
            typeof paragraph === "string" ? (
              <p key={paragraph} className="tooltip__text">
                {paragraph}
              </p>
            ) : (
              <p key={paragraph.warning} className="tooltip__warning" role="note">
                {paragraph.warning}
              </p>
            ),
          )}
        </div>
        {info.facts.length > 0 && (
          <dl className="tooltip__facts">
            {info.facts.map((fact) => (
              <div key={fact.label}>
                <dt>{fact.label}</dt>
                <dd>{fact.value}</dd>
              </div>
            ))}
          </dl>
        )}
        {slot !== undefined && <div ref={slot} className="tooltip__data" />}
      </div>
    </>
  );
}

/** The part the pointer or focus is on, its element, where that was on the page, the frame its drawer is centred across, and its colour. */
interface Hovered {
  readonly key: string;
  readonly info: PartInfo;
  readonly element: Element;
  readonly anchor: Box;
  readonly frame: Box;
  readonly tone: string | undefined;
}

/**
 * The box of the panel `element` is drawn in, the nearest element marked
 * `data-tooltip-frame`, or of the whole window outside one.
 */
function frameOf(element: Element): Box {
  const panel = element.closest("[data-tooltip-frame]");
  return (
    panel?.getBoundingClientRect() ?? {
      left: 0,
      top: 0,
      width: document.documentElement.clientWidth,
      height: window.innerHeight,
    }
  );
}

/** A part's colour: its `--tone`, which the `tone--*` classes set, if it has one. */
function toneOf(element: Element): string | undefined {
  const tone = getComputedStyle(element).getPropertyValue("--tone").trim();
  return tone === "" ? undefined : tone;
}

/** The part `key`, drawn by `element`, where it is now. */
function pointedAt(key: string, info: PartInfo, element: Element): Hovered {
  return {
    key,
    info,
    element,
    anchor: element.getBoundingClientRect(),
    frame: frameOf(element),
    tone: toneOf(element),
  };
}

/** What makes an SVG group a part: explained on hover and focus. */
export type PartProps = (key: string, info: PartInfo) => SVGProps<SVGGElement>;

export interface PartTooltip {
  /** The key of the part being explained. */
  readonly hovered: string | undefined;
  /** Props that explain the part `key` with `info` while it is pointed at or focused. */
  readonly partProps: PartProps;
  /**
   * Explains the part `key`, drawn by `element`, with `info`, and stops: for
   * a drawing that hears the pointer for many parts at once. Both stay the
   * same from draw to draw.
   */
  readonly explain: (key: string, info: PartInfo, element: Element) => void;
  readonly hide: () => void;
  /**
   * Keeps the drawer open on the part `key`, whatever is pointed at, or lets
   * it go if it was kept there. It stays the same from draw to draw.
   */
  readonly hold: (key: string, info: PartInfo, element: Element) => void;
  /** The key of the part the drawer is kept open on. */
  readonly held: string | undefined;
  /** The key of the part the drawer is open on, kept or only pointed at. */
  readonly shown: string | undefined;
  /** Where in the open drawer a view puts what it adds to the explanation. */
  readonly slot: HTMLElement | null;
  /** Closes the tooltip; returns whether one was open. */
  readonly dismiss: () => boolean;
  /** The tooltip, to render once anywhere: it is drawn over the page, or by a dock at the window's right. */
  readonly tooltip: ReactNode;
}

/** A panel kept at the window's right in place of the drawer. */
export interface Dock {
  /** What it explains until something is pointed at, and, unless it `lingers`, once nothing is. */
  readonly resting: PartInfo;
  /** Whether it goes on explaining the last part pointed at once the pointer leaves it. */
  readonly lingers: boolean;
}

/**
 * One tooltip shared by every part of a drawing, shown only while a part is
 * pointed at or focused: a drawer out of the window's bottom edge (its top
 * for a part down there), centred across the panel marked
 * `data-tooltip-frame` that the part is in, so it never covers the part it explains or those
 * round it, edged in the part's colour. A part may be held, which keeps its
 * drawer open until it is let go. Otherwise it stays where it was put, so a
 * scroll that moves the part closes it (other panes scroll as the console
 * runs), and so does Escape.
 *
 * With a `dock` it is a panel down the window's right instead, always
 * there, explaining what is pointed at, or else what it rests on; a dock that
 * `lingers` goes on explaining the last part pointed at, until another is or
 * it is dismissed.
 */
export function usePartTooltip(dock?: Dock): PartTooltip {
  const [hovered, setHovered] = useState<Hovered>();
  const [held, setHeld] = useState<Hovered>();
  const [last, setLast] = useState<Hovered>();
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const shown = held ?? hovered ?? (dock?.lingers === true ? last : undefined);
  const id = useId();

  const element = hovered?.element;
  useEffect(() => {
    if (element === undefined) {
      return;
    }
    const onScroll = (event: Event) => {
      if (event.target instanceof Node && event.target.contains(element)) {
        setHovered(undefined);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setHovered(undefined);
      }
    };
    window.addEventListener("scroll", onScroll, { capture: true, passive: true });
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("scroll", onScroll, { capture: true });
      window.removeEventListener("keydown", onKey);
    };
  }, [element]);

  // A drawer kept open is put in its place again when the window changes size.
  const heldElement = held?.element;
  useEffect(() => {
    if (heldElement === undefined) {
      return;
    }
    const onResize = () => {
      setHeld((now) => now && pointedAt(now.key, now.info, now.element));
    };
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
    };
  }, [heldElement]);

  const show = useCallback((key: string, info: PartInfo, target: Element) => {
    const pointed = pointedAt(key, info, target);
    setHovered(pointed);
    setLast(pointed);
  }, []);
  const hide = useCallback(() => {
    setHovered(undefined);
  }, []);
  const hold = useCallback((key: string, info: PartInfo, target: Element) => {
    setHeld((now) => (now?.key === key ? undefined : pointedAt(key, info, target)));
  }, []);

  return {
    hovered: hovered?.key,
    partProps: (key, info) => ({
      "aria-describedby": held === undefined && hovered?.key === key ? id : undefined,
      onPointerEnter: (event) => {
        show(key, info, event.currentTarget);
      },
      onPointerLeave: hide,
      onFocus: (event) => {
        show(key, info, event.currentTarget);
      },
      onBlur: hide,
    }),
    explain: show,
    hide,
    hold,
    held: held?.key,
    shown: shown?.key,
    slot,
    dismiss: () => {
      setHovered(undefined);
      setHeld(undefined);
      setLast(undefined);
      // A dock is there whatever is pointed at: only a part kept in it is let go.
      return (dock === undefined ? shown : held) !== undefined;
    },
    tooltip:
      dock !== undefined ? (
        <PartDock
          id={id}
          part={(shown?.info ?? dock.resting).part}
          tone={shown?.tone}
          onRelease={
            held &&
            (() => {
              setHeld(undefined);
            })
          }
        >
          <PartDetails key={shown?.key} info={shown?.info ?? dock.resting} slot={setSlot} />
        </PartDock>
      ) : (
        shown !== undefined && (
          <Tooltip
            id={id}
            anchor={shown.anchor}
            frame={shown.frame}
            tone={shown.tone}
            held={
              held && {
                name: held.info.name,
                onClose: () => {
                  setHeld(undefined);
                },
              }
            }
          >
            <PartDetails info={shown.info} slot={setSlot} />
          </Tooltip>
        )
      ),
  };
}

/** Calls `activate` on a click, or on Enter or Space, as a button does. */
export function activation(activate: (element: Element) => void): SVGProps<SVGGElement> {
  return {
    onClick: (event) => {
      activate(event.currentTarget);
    },
    onKeyDown: (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        activate(event.currentTarget);
      }
    },
  };
}
