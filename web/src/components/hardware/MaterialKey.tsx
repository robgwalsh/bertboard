import { useId, type ReactNode } from "react";
import { BOARD_MATERIALS, type BoardMaterial } from "../../views/hardware-parts";
import { BrushedMetal } from "./TracedArt";

/** A swatch's size, in its own units, which are the page's pixels. */
const WIDTH = 40;
const HEIGHT = 24;

/** The bare board a swatch is drawn on. */
const ground = (
  <rect className="mobo__pcb" x={1} y={1} width={WIDTH - 2} height={HEIGHT - 2} rx={3} />
);

/**
 * Each material drawn small, with the board's own classes, so the key's
 * colours are the drawing's, and bare metal with its sheen, the filter `brushed`.
 */
const swatches = (brushed: string): Readonly<Record<BoardMaterial, ReactNode>> => ({
  board: ground,
  copper: (
    <>
      {ground}
      <g className="mobo__pours">
        <path d="M24 2H38V22H24z" />
      </g>
      <g className="mobo__copper">
        <path d="M2 8H12L18 14H24" strokeWidth={2.5} />
      </g>
    </>
  ),
  solder: (
    <>
      {ground}
      <g className="mobo__copper">
        <path d="M11 12H29" strokeWidth={2.5} />
      </g>
      <circle className="mobo__pad" cx={11} cy={12} r={4.5} />
      <circle className="mobo__pad" cx={29} cy={12} r={4.5} />
    </>
  ),
  plating: (
    <>
      {ground}
      <g className="mobo__plating" filter={`url(#${brushed})`}>
        <path d="M1 1H39V10H1z" />
      </g>
    </>
  ),
  ink: (
    <>
      {ground}
      <path className="mobo__ink" d="M10 7H30V17H10zM4 12H10M30 12H36" strokeWidth={1.2} />
    </>
  ),
  hole: (
    <>
      {ground}
      <circle className="mobo__hole" cx={20} cy={12} r={6} />
    </>
  ),
  steel: (
    <>
      <rect className="mobo__rf-board" x={6} y={6} width={28} height={12} />
      <circle className="mobo__solder" cx={13} cy={12} r={2.5} />
      <circle className="mobo__solder" cx={27} cy={12} r={2.5} />
      <g className="mobo__frame" filter={`url(#${brushed})`}>
        <path d="M1 1H39V23H1zM6 6V18H34V6z" />
      </g>
    </>
  ),
});

/** The board's key: what each colour of the drawing is made of. */
export function MaterialKey() {
  const brushedId = useId();
  const swatch = swatches(brushedId);
  return (
    <div className="material-key">
      <svg className="material-key__defs" aria-hidden="true">
        <BrushedMetal id={brushedId} />
      </svg>
      <ul aria-label="What the board is made of">
        {BOARD_MATERIALS.map(({ material, name, text }) => (
          <li key={material}>
            <svg viewBox={`0 0 ${String(WIDTH)} ${String(HEIGHT)}`} aria-hidden="true">
              {swatch[material]}
            </svg>
            <span>
              <strong>{name}</strong> {text}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
