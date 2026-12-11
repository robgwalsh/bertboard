import { useId, type CSSProperties } from "react";
import type { MapWindow } from "../../boards/types";
import type { BankWindows } from "../../emulator";
import { mapSegments } from "../../views/board-diagram";

interface MemoryMapProps {
  readonly title: string;
  readonly windows: readonly MapWindow[];
  readonly start: number;
  readonly end: number;
  /** The running board's banks, when this is the board running. */
  readonly live?: { readonly banks: BankWindows; readonly side: "cpu" | "ppu" };
  /** Called with the slice the pointer comes onto, and with undefined when it leaves. */
  readonly onTrace: (window: MapWindow | undefined) => void;
  /** The slices lit, while something on the board or its maps is pointed at. */
  readonly lit: ReadonlySet<MapWindow> | undefined;
}

/**
 * One side of a board's memory map, as a bar of its windows: fixed,
 * switched, RAM or nothing. Pointing at a slice lights it, and the parts
 * behind it on the board's drawing.
 */
export function MemoryMap({ title, windows, start, end, live, onTrace, lit }: MemoryMapProps) {
  const segments = mapSegments(windows, start, end, live);
  const titleId = useId();
  return (
    <figure className="memory-map" aria-labelledby={titleId}>
      <figcaption id={titleId} className="memory-map__title">
        {title}
      </figcaption>
      <ol
        className={
          lit === undefined ? "memory-map__bar" : "memory-map__bar memory-map__bar--tracing"
        }
      >
        {segments.map((segment) => (
          <li
            key={segment.window.start}
            className={[
              "memory-map__window",
              `memory-map__window--${segment.window.kind}`,
              lit?.has(segment.window) === true && "memory-map__window--lit",
            ]
              .filter((name) => name !== false)
              .join(" ")}
            style={{ "--share": segment.share } as CSSProperties}
            title={`${segment.range}: ${segment.window.label}`}
            onPointerEnter={() => {
              onTrace(segment.window);
            }}
            onPointerLeave={() => {
              onTrace(undefined);
            }}
          >
            <span className="memory-map__range">{segment.range}</span>
            <span className="memory-map__label">{segment.window.label}</span>
            {segment.now !== undefined && (
              <span className="memory-map__now">now {segment.now}</span>
            )}
          </li>
        ))}
      </ol>
    </figure>
  );
}
