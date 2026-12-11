import { useEffect, useRef, type PointerEvent } from "react";
import type { FrameSummary } from "../trace/categories";
import { categoryStyle } from "../views/category-styles";
import { eventAtFraction, scrubCategories } from "../views/terminal-model";

const COLUMNS = 512;

interface ScrubBarProps {
  readonly summary: FrameSummary;
  readonly current: number;
  readonly onSelect: (index: number) => void;
}

/** The whole frame as a strip, coloured by category; drag along it to select a cycle. */
export function ScrubBar({ summary, current, onSelect }: ScrubBarProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const count = summary.categories.length;

  useEffect(() => {
    const context = canvasRef.current?.getContext("2d");
    if (context == null) {
      return;
    }
    const strip = scrubCategories(summary.categories, COLUMNS);
    for (let column = 0; column < COLUMNS; column++) {
      context.fillStyle = categoryStyle(strip[column] ?? 0).fill;
      context.fillRect(column, 0, 1, 1);
    }
  }, [summary]);

  const scrub = (event: PointerEvent<HTMLCanvasElement>) => {
    if (event.type === "pointermove" && event.buttons === 0) {
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    onSelect(eventAtFraction((event.clientX - rect.left) / rect.width, count));
  };

  return (
    <div className="scrub">
      <div className="scrub__track">
        <canvas
          ref={canvasRef}
          width={COLUMNS}
          height={1}
          aria-label="Frame timeline: drag to select a cycle"
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            scrub(event);
          }}
          onPointerMove={scrub}
        />
        {count > 0 && (
          <div
            className="scrub__marker"
            style={{ left: `${String(((current + 0.5) / count) * 100)}%` }}
          />
        )}
      </div>
    </div>
  );
}
