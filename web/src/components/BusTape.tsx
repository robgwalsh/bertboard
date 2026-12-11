import { useVirtualizer } from "@tanstack/react-virtual";
import { useEffect, useRef, type KeyboardEvent } from "react";
import type { FrameSummary } from "../trace/categories";
import { ACCESS_KIND_NAMES, placeAt, type EventColumns } from "../trace/events";
import { categoryStyle, SPILL_STYLE } from "../views/category-styles";
import { hex } from "../views/terminal-model";
import { useSession } from "./session-context";

const ROW_HEIGHT = 18;
const PAGE_ROWS = 20;

interface BusTapeProps {
  readonly events: EventColumns;
  readonly summary: FrameSummary;
  /** The selected event, or the newest while running. */
  readonly current: number;
  readonly following: boolean;
  readonly onSelect: (index: number) => void;
}

/** Every bus cycle of the frame, one row each, coloured by category and named. */
export function BusTape({ events, summary, current, following, onSelect }: BusTapeProps) {
  const session = useSession();
  const scrollerRef = useRef<HTMLDivElement>(null);
  const spills = new Set(summary.spills);
  const virtualizer = useVirtualizer({
    count: events.count,
    getScrollElement: () => scrollerRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 12,
    initialRect: { width: 640, height: ROW_HEIGHT * PAGE_ROWS },
  });

  useEffect(() => {
    if (events.count > 0) {
      virtualizer.scrollToIndex(current, { align: following ? "end" : "auto" });
    }
  }, [virtualizer, current, following, events]);

  const move = (event: KeyboardEvent) => {
    const steps: Partial<Record<string, number>> = {
      ArrowUp: -1,
      ArrowDown: 1,
      PageUp: -PAGE_ROWS,
      PageDown: PAGE_ROWS,
      Home: -events.count,
      End: events.count,
    };
    const step = steps[event.key];
    if (step !== undefined) {
      event.preventDefault();
      onSelect(Math.min(Math.max(current + step, 0), events.count - 1));
    }
  };

  return (
    <div className="tape">
      <div className="tape__heading" aria-hidden="true">
        <span>cycle</span>
        <span>line:dot</span>
        <span>addr</span>
        <span>data</span>
        <span>access</span>
        <span>name</span>
      </div>
      <div
        ref={scrollerRef}
        className="tape__scroller"
        role="listbox"
        aria-label="Bus cycles this frame"
        aria-activedescendant={`tape-row-${String(current)}`}
        tabIndex={0}
        data-own-keys
        onKeyDown={move}
      >
        <div className="tape__rows" style={{ height: virtualizer.getTotalSize() }}>
          {virtualizer.getVirtualItems().map((item) => {
            const i = item.index;
            const addr = events.addrs[i] ?? 0;
            const spill = spills.has(i);
            const colour = spill
              ? SPILL_STYLE.text
              : categoryStyle(summary.categories[i] ?? 0).text;
            return (
              <div
                key={item.key}
                id={`tape-row-${String(i)}`}
                role="option"
                aria-selected={i === current}
                className={i === current ? "tape__row tape__row--current" : "tape__row"}
                style={{
                  transform: `translateY(${String(item.start)}px)`,
                  color: colour,
                }}
                onClick={() => {
                  onSelect(i);
                }}
              >
                <span>{String(events.cycles[i] ?? 0n)}</span>
                <span>
                  {events.scanlines[i]}:{events.dots[i]}
                </span>
                <span>${hex(addr, 4)}</span>
                <span>${hex(events.data[i] ?? 0, 2)}</span>
                <span>{ACCESS_KIND_NAMES[events.kinds[i] ?? 0]}</span>
                <span>
                  {session.placeName(placeAt(events, i)) ?? ""}
                  {spill && " · spill"}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
