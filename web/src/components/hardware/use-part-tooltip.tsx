import { useCallback, useEffect, useId, useState, type ReactNode, type SVGProps } from "react";
import type { PartInfo } from "../../views/hardware-parts";
import type { Box } from "../../views/tooltip-place";
import { Tooltip } from "../Tooltip";

/** A part's explanation, as its tooltip shows it. */
export function PartDetails({ info }: { readonly info: PartInfo }) {
  return (
    <>
      <p className="tooltip__tab">{info.part}</p>
      <div className="tooltip__drawer">
        <div className="tooltip__about">
          <p className="tooltip__name">{info.name}</p>
          {info.paragraphs.map((paragraph) => (
            <p key={paragraph} className="tooltip__text">
              {paragraph}
            </p>
          ))}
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
  /** Closes the tooltip; returns whether one was open. */
  readonly dismiss: () => boolean;
  /** The tooltip, to render once anywhere: it is drawn over the page. */
  readonly tooltip: ReactNode;
}

/**
 * One tooltip shared by every part of a drawing, shown only while a part is
 * pointed at or focused: a drawer out of the window's bottom edge (its top
 * for a part down there), centred across the panel marked
 * `data-tooltip-frame` that the part is in, so it never covers the part it explains or those
 * round it, edged in the part's colour. It stays where it was put, so a
 * scroll that moves the part closes it (other panes scroll as the console
 * runs), and so does Escape.
 */
export function usePartTooltip(): PartTooltip {
  const [hovered, setHovered] = useState<Hovered>();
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

  const show = useCallback((key: string, info: PartInfo, target: Element) => {
    setHovered({
      key,
      info,
      element: target,
      anchor: target.getBoundingClientRect(),
      frame: frameOf(target),
      tone: toneOf(target),
    });
  }, []);
  const hide = useCallback(() => {
    setHovered(undefined);
  }, []);

  return {
    hovered: hovered?.key,
    partProps: (key, info) => ({
      "aria-describedby": hovered?.key === key ? id : undefined,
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
    dismiss: () => {
      const open = hovered !== undefined;
      setHovered(undefined);
      return open;
    },
    tooltip: hovered !== undefined && (
      <Tooltip id={id} anchor={hovered.anchor} frame={hovered.frame} tone={hovered.tone}>
        <PartDetails info={hovered.info} />
      </Tooltip>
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
