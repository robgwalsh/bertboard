import { memo, useId, type ReactNode } from "react";
import type { Point } from "../../views/board-trace";
import {
  LABEL_SIZE,
  PAD_REACH,
  passiveBox,
  resistorBands,
  type Passive,
  type TracedDrawing,
} from "../../views/traced-board";

const BAND_WIDTH = 1.5;

/**
 * A resistor's colour bands for `ohms`, by where each sits along its body
 * from its middle: two digits, the multiplier, and gold for 5% tolerance.
 */
function bandsOf(ohms: number): readonly { readonly offset: number; readonly colour: string }[] {
  const [first, second, power] = resistorBands(ohms);
  return [
    { offset: -4.5, colour: String(first) },
    { offset: -1.5, colour: String(second) },
    { offset: 1.5, colour: String(power) },
    { offset: 4.5, colour: "gold" },
  ];
}

/**
 * An inductor's bands: 39 µH, orange, white, black, as the colour code reads
 * inductors in microhenries; the boards traced so far have one, the
 * NES-CPU-07's FC1.
 */
const INDUCTOR_BANDS = [
  { offset: -3, colour: "3" },
  { offset: 0, colour: "9" },
  { offset: 3, colour: "0" },
] as const;

/** A part's body, drawn lying across the board and centred on the origin. */
function PartBody({ passive }: { readonly passive: Passive }) {
  const box = passiveBox(passive);
  const [length, across] = passive.vertical ? [box.height, box.width] : [box.width, box.height];
  const body = { x: -length / 2, y: -across / 2, width: length, height: across };
  const bands = (list: readonly { readonly offset: number; readonly colour: string }[]) =>
    list.map(({ offset, colour }) => (
      <rect
        key={offset}
        x={offset - BAND_WIDTH / 2}
        y={body.y}
        width={BAND_WIDTH}
        height={across}
        className={`mobo__band--${colour}`}
      />
    ));
  switch (passive.kind) {
    case "ceramic":
      return <ellipse rx={length / 2} ry={across / 2} className="mobo__ceramic" />;
    case "disc":
      return <circle r={length / 2} className="mobo__ceramic" />;
    case "electrolytic":
      return (
        <g className="mobo__electrolytic">
          <circle r={length / 2} />
          <path d={`M2.5 ${String(1 - length / 2)}v${String(length - 2)}`} />
        </g>
      );
    case "can":
      return (
        <g className="mobo__can">
          <rect {...body} rx={3} />
          <rect
            x={body.x + length - 4}
            y={body.y + 1}
            width={3}
            height={across - 2}
            rx={1}
            className="mobo__can-end"
          />
        </g>
      );
    case "trimmer":
      return (
        <g className="mobo__trimmer">
          <circle r={length / 2} />
          <circle r={length / 4} className="mobo__trimmer-dial" />
          <path d="M-2.6 0h5.2" />
        </g>
      );
    case "resistor":
      return (
        <g className="mobo__resistor">
          <rect {...body} rx={2.2} className="mobo__resistor-body" />
          {passive.ohms !== undefined && bands(bandsOf(passive.ohms))}
        </g>
      );
    case "network":
      return (
        <rect
          {...body}
          rx={1}
          className={passive.blue ? "mobo__network mobo__network--blue" : "mobo__network"}
        />
      );
    case "empty":
      return (
        <g className="mobo__empty">
          {[-1, 1].map((end) => (
            <circle key={end} cx={end * (length / 2 - PAD_REACH / 2)} r={2.2} />
          ))}
          {passive.label !== undefined && (
            <>
              <rect
                x={PAD_REACH - length / 2}
                y={body.y}
                width={length - 2 * PAD_REACH}
                height={across}
              />
              <text y={LABEL_SIZE * 0.36}>{passive.label}</text>
            </>
          )}
        </g>
      );
    case "transistor":
      return (
        <g className="mobo__transistor">
          <rect {...body} rx={1} />
          <path d={`M${String(body.x + 1)} ${String(body.y + 1.2)}h${String(length - 2)}`} />
        </g>
      );
    case "axial":
      return (
        <g className="mobo__axial">
          <rect {...body} rx={2} />
          <rect x={-1} y={body.y} width={2} height={across} className="mobo__axial-band" />
        </g>
      );
    case "ferrite":
      return <rect {...body} rx={2} className="mobo__ferrite" />;
    case "resonator":
      return <rect {...body} rx={1} className="mobo__resonator" />;
    case "inductor":
      return (
        <g className="mobo__inductor">
          <rect {...body} rx={2} />
          {bands(INDUCTOR_BANDS)}
        </g>
      );
  }
}

/**
 * A part where the board has it, turned upright if it stands up and down the
 * board, over its legs: each a wire from under its body to its solder joint.
 */
export function PassivePart({ passive }: { readonly passive: Passive }) {
  const turn = passive.vertical ? "rotate(-90)" : undefined;
  return (
    <g transform={`translate(${String(passive.x)} ${String(passive.y)})`}>
      {passive.joints.map(([x, y]) => (
        <g key={`${String(x)},${String(y)}`}>
          <circle cx={x} cy={y} r={passive.jointRadius} className="mobo__pad" />
          <path d={`M0 0L${String(x)} ${String(y)}`} className="mobo__leg" />
        </g>
      ))}
      <g transform={turn}>
        <PartBody passive={passive} />
      </g>
    </g>
  );
}

/** A traced board's copper: its pours, then its tracks, each as wide as the photograph has it. */
export function TracedCopper({ drawing }: { readonly drawing: TracedDrawing }) {
  return (
    <>
      <g className="mobo__pours">
        {drawing.pours.map((d) => (
          <path key={d} d={d} />
        ))}
      </g>
      <g className="mobo__copper">
        {drawing.copper.map(({ d, width }) => (
          <path key={d} d={d} strokeWidth={width} />
        ))}
      </g>
    </>
  );
}

/**
 * The bare metal a traced board is mounted in, beside it: a can's walls,
 * its brackets and its jacks' barrels, with plating's brushed sheen.
 */
export function TracedFrame({ drawing }: { readonly drawing: TracedDrawing }) {
  const brushedId = useId();
  return (
    <>
      <defs>
        <BrushedMetal id={brushedId} />
      </defs>
      <g className="mobo__frame" filter={`url(#${brushedId})`}>
        {drawing.frame.map((d) => (
          <path key={d} d={d} />
        ))}
      </g>
    </>
  );
}

/** A solder side's joints and fills of solder, as the photograph has them. */
export function TracedSolder({ drawing }: { readonly drawing: TracedDrawing }) {
  return (
    <g className="mobo__solder">
      {drawing.solder.map((d) => (
        <path key={d} d={d} />
      ))}
    </g>
  );
}

interface TracedArtProps {
  readonly drawing: TracedDrawing;
  /** The solder pads to draw (a drawing leaves out those its own parts cover), and their radius. */
  readonly pads: readonly Point[];
  readonly padRadius: number;
  /** The small parts to draw, where the drawing puts them. */
  readonly passives: readonly Passive[];
  /** What the drawing adds over the printing and under the small parts: metal, boxes, stickers. */
  readonly between?: ReactNode;
  /** What the drawing adds over everything. */
  readonly over?: ReactNode;
}

/**
 * Bare tinned metal's sheen, as a filter over its flat grey: fine streaks
 * along it, lighter and darker, over broad soft mottling, from noise
 * stretched along the board's length.
 */
export function BrushedMetal({ id }: { readonly id: string }) {
  return (
    <filter id={id} x="0" y="0" width="1" height="1" colorInterpolationFilters="sRGB">
      <feTurbulence
        type="fractalNoise"
        baseFrequency="0.005 0.45"
        numOctaves={2}
        seed={3}
        result="streaks"
      />
      <feTurbulence
        type="fractalNoise"
        baseFrequency="0.035"
        numOctaves={2}
        seed={8}
        result="mottle"
      />
      <feColorMatrix
        in="streaks"
        values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0.9 0 0 0 -0.4"
        result="light"
      />
      <feColorMatrix
        in="streaks"
        values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 -0.8 0 0 0.38"
        result="dark"
      />
      <feColorMatrix
        in="mottle"
        values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0.7 0 -0.32"
        result="patches"
      />
      <feMerge result="sheen">
        <feMergeNode in="SourceGraphic" />
        <feMergeNode in="patches" />
        <feMergeNode in="dark" />
        <feMergeNode in="light" />
      </feMerge>
      <feComposite in="sheen" in2="SourceGraphic" operator="in" />
    </filter>
  );
}

/**
 * A traced board as its photograph shows it, to scale: the board, its
 * copper, plated contacts and pads, its printing and labels, and its small parts. It never
 * changes, so it is drawn once.
 */
export const TracedArt = memo(function TracedArt({
  drawing,
  pads,
  padRadius,
  passives,
  between,
  over,
}: TracedArtProps) {
  const brushedId = useId();
  return (
    <g aria-hidden="true">
      <defs>
        <BrushedMetal id={brushedId} />
      </defs>
      {drawing.edge === undefined ? (
        <rect className="mobo__pcb" {...drawing.placed("board")} rx={10} />
      ) : (
        <path className="mobo__pcb" d={drawing.edge} />
      )}
      <TracedCopper drawing={drawing} />
      <g className="mobo__plating" filter={`url(#${brushedId})`}>
        {drawing.plating.map((d) => (
          <path key={d} d={d} />
        ))}
      </g>
      <g className="mobo__contacts">
        {drawing.contacts.map((d) => (
          <path key={d} d={d} />
        ))}
      </g>
      <TracedSolder drawing={drawing} />
      {pads.map(([x, y]) => (
        <circle
          key={`${String(x)},${String(y)}`}
          cx={x}
          cy={y}
          r={padRadius}
          className="mobo__pad"
        />
      ))}
      <g className="mobo__patches">
        {drawing.patches.map((d) => (
          <path key={d} d={d} />
        ))}
      </g>
      <path className="mobo__ink" d={drawing.silk} strokeWidth={drawing.silkWidth} />
      <g className="mobo__labels">
        {drawing.labels.map((label) => (
          <path
            key={label.d}
            className="mobo__ink mobo__label"
            d={label.d}
            strokeWidth={label.width}
          />
        ))}
      </g>
      {drawing.holes.map((hole) => (
        <circle
          key={`${String(hole.x)},${String(hole.y)}`}
          cx={hole.x}
          cy={hole.y}
          r={drawing.holeRadius}
          className="mobo__hole"
        />
      ))}
      {drawing.screws.map((hole) => (
        <circle
          key={`${String(hole.x)},${String(hole.y)}`}
          cx={hole.x}
          cy={hole.y}
          r={hole.r}
          className="mobo__hole mobo__hole--bare"
        />
      ))}
      {between}
      {passives.map((passive) => (
        <PassivePart key={`${String(passive.x)},${String(passive.y)}`} passive={passive} />
      ))}
      {over}
    </g>
  );
});
