import { useEffect, useId, useState, type ReactNode, type SVGProps } from "react";
import type { PartInfo } from "../../views/hardware-parts";
import type { Box } from "../../views/tooltip-place";
import { Tooltip } from "../Tooltip";

/** A part's explanation, as its tooltip shows it. */
export function PartDetails({ info }: { readonly info: PartInfo }) {
  return (
    <>
      <div className="tooltip__about">
        <p className="tooltip__name">{info.name}</p>
        <p className="tooltip__part">{info.part}</p>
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
    </>
  );
}

/** The part the pointer or focus is on, its element, where that was on the page, and the frame its tooltip docks in, if it docks. */
interface Hovered {
  readonly key: string;
  readonly info: PartInfo;
  readonly element: Element;
  readonly anchor: Box;
  readonly dock: Box | undefined;
}

/** What makes an SVG group a part: explained on hover and focus. */
export type PartProps = (key: string, info: PartInfo) => SVGProps<SVGGElement>;

export interface PartTooltip {
  /** The key of the part being explained. */
  readonly hovered: string | undefined;
  /** Props that explain the part `key` with `info` while it is pointed at or focused. */
  readonly partProps: PartProps;
  /** Closes the tooltip; returns whether one was open. */
  readonly dismiss: () => boolean;
  /** The tooltip, to render once anywhere: it is drawn over the page. */
  readonly tooltip: ReactNode;
}

/**
 * One tooltip shared by every part of a drawing, shown only while a part is
 * pointed at or focused. It goes beside the part, or, where `dockIn` gives
 * an element, across that element's foot (its head for a part down there),
 * over it, so it never covers the part it explains or those round it. It stays where it was
 * put, so a scroll that moves the part closes it (other panes scroll as the
 * console runs), and so does Escape.
 */
export function usePartTooltip(dockIn?: () => Element | null): PartTooltip {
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

  const show = (key: string, info: PartInfo, target: Element) => {
    setHovered({
      key,
      info,
      element: target,
      anchor: target.getBoundingClientRect(),
      dock: dockIn?.()?.getBoundingClientRect(),
    });
  };
  const hide = () => {
    setHovered(undefined);
  };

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
    dismiss: () => {
      const open = hovered !== undefined;
      setHovered(undefined);
      return open;
    },
    tooltip: hovered !== undefined && (
      <Tooltip id={id} anchor={hovered.anchor} dock={hovered.dock}>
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
