import { memo } from "react";
import { lightsFor, tourLights, type Lights } from "../../views/netlist/lights";
import type { Signal } from "../../views/netlist/signals";

/** How far a lit part's outline stands off it, and a lit pin's dot's radius. */
const OUTLINE_GAP = 2;
const DOT_RADIUS = 3.6;

function Lit({ lights, dim = false }: { readonly lights: Lights; readonly dim?: boolean }) {
  const lines = lights.links
    .map(({ from, to }) => `M${String(from.x)} ${String(from.y)}L${String(to.x)} ${String(to.y)}`)
    .join("");
  return (
    <g className={`lights tone--${lights.tone}${dim ? " lights--dim" : ""}`}>
      {lines !== "" && <path d={lines} className="lights__line" />}
      {lights.boxes.map((box) => (
        <rect
          key={`${String(box.x)},${String(box.y)}`}
          x={box.x - OUTLINE_GAP}
          y={box.y - OUTLINE_GAP}
          width={box.width + 2 * OUTLINE_GAP}
          height={box.height + 2 * OUTLINE_GAP}
          rx={3}
          className="lights__part"
        />
      ))}
      {lights.dots.map(({ x, y }) => (
        <circle
          key={`${String(x)},${String(y)}`}
          cx={x}
          cy={y}
          r={DOT_RADIUS}
          className="lights__pin"
        />
      ))}
    </g>
  );
}

/** A signal's tour, at one of its stops. */
export interface Tour {
  readonly signal: Signal;
  readonly stop: number;
}

/**
 * What is lit over the board: the circuit of the part pointed at, or what
 * the pin pointed at is wired to; and while a signal is followed, where it
 * is and where it has been. It never takes the pointer.
 */
export const BoardLights = memo(function BoardLights({
  hovered,
  tour,
}: {
  /** The tooltip key of the part pointed at. */
  readonly hovered: string | undefined;
  readonly tour: Tour | undefined;
}) {
  const lights = hovered === undefined ? undefined : lightsFor(hovered);
  const followed = tour && tourLights(tour.signal, tour.stop);
  return (
    <g className="board-lights" aria-hidden="true">
      {followed !== undefined && (
        <>
          <Lit lights={followed.before} dim />
          <Lit lights={followed.now} />
        </>
      )}
      {lights !== undefined && <Lit lights={lights} />}
    </g>
  );
});
