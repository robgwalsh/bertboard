import {
  useId,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { localSettings } from "../../settings";
import { SPLIT, parseShare, shareAfterKey, shareAt, shareText } from "../../views/chip-split";
import { LAYOUT_KEYS } from "../use-layout";

function percent(share: number): number {
  return Math.round(share * 100);
}

/**
 * A part opened in the Hardware panel: its drawing centred in the left
 * column, as the mainboard is in the panel, and its tables in a column of
 * their own at the right. The handle between them moves the line, dragged
 * or by the arrow keys, Home and End, and the line is remembered across
 * visits.
 */
export function ChipSplit({
  drawing,
  detail,
}: {
  readonly drawing: ReactNode;
  readonly detail: ReactNode;
}) {
  const splitRef = useRef<HTMLDivElement>(null);
  const drawingId = useId();
  const [share, setShare] = useState(() => parseShare(localSettings.read(LAYOUT_KEYS.chipSplit)));
  const [dragging, setDragging] = useState(false);

  const keep = (next: number) => {
    setShare(next);
    localSettings.write(LAYOUT_KEYS.chipSplit, shareText(next));
  };
  const follow = (event: PointerEvent) => {
    const box = splitRef.current?.getBoundingClientRect();
    return box === undefined ? share : shareAt(event.clientX, box.left, box.width);
  };

  return (
    <div
      ref={splitRef}
      className={dragging ? "chip-split chip-split--dragging" : "chip-split"}
      style={{ "--drawing-share": share } as CSSProperties}
    >
      <div id={drawingId} className="chip-split__drawing">
        {drawing}
      </div>
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize the drawing and its tables"
        aria-controls={drawingId}
        aria-valuemin={percent(SPLIT.min)}
        aria-valuemax={percent(SPLIT.max)}
        aria-valuenow={percent(share)}
        aria-valuetext={`Drawing ${String(percent(share))}% of the width`}
        tabIndex={0}
        className="chip-split__handle"
        data-own-keys
        onPointerDown={(event) => {
          if (event.button !== 0) {
            return;
          }
          event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
          setDragging(true);
        }}
        onPointerMove={(event) => {
          if (dragging) {
            setShare(follow(event));
          }
        }}
        onPointerUp={(event) => {
          if (dragging) {
            keep(follow(event));
          }
        }}
        onLostPointerCapture={() => {
          setDragging(false);
        }}
        onKeyDown={(event: KeyboardEvent) => {
          const next = shareAfterKey(event.key, share);
          if (next !== undefined) {
            event.preventDefault();
            keep(next);
          }
        }}
      />
      <div className="chip-split__detail">{detail}</div>
    </div>
  );
}
