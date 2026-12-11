import { Button, type ButtonName } from "../../input/buttons";
import { PAD_HEIGHT, PAD_WIDTH } from "../../views/motherboard";

/*
 * The standard controller (NES-004) at 1.4 units to the millimetre: a light
 * grey shell, a black faceplate, grey stripes over Select and Start in their
 * grey well, red A and B in grey squares, and the lettering in red. Every
 * position is from the pad's top left.
 */

/** The black faceplate inside the grey shell, which shows more at the top. */
const FACE = { x: 5, y: 10, width: PAD_WIDTH - 10, height: PAD_HEIGHT - 15 } as const;

/** The middle of the d-pad, how far its arms reach from there, and half an arm's width. */
const CROSS = { x: 33, y: 42, reach: 19, half: 6 } as const;

/** The d-pad's outline, a cross. */
const CROSS_PATH = (() => {
  const { x, y, reach, half } = CROSS;
  const arm = reach - half;
  const width = 2 * half;
  return `M${String(x - half)} ${String(y - reach)}h${String(width)}v${String(arm)}h${String(arm)}v${String(width)}h${String(-arm)}v${String(arm)}h${String(-width)}v${String(-arm)}h${String(-arm)}v${String(-width)}h${String(arm)}z`;
})();

/** An arm of the d-pad: its rectangle and the arrow moulded into it. */
interface Arm {
  readonly name: "Up" | "Down" | "Left" | "Right";
  readonly box: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  };
  readonly arrow: string;
}

const ARMS: readonly Arm[] = (() => {
  const { x, y, reach, half } = CROSS;
  const arm = reach - half;
  const across = 2 * half;
  /** An arrow whose tip is `tip` and which points along (dx, dy). */
  const arrow = (tipX: number, tipY: number, dx: number, dy: number) =>
    `M${String(tipX)} ${String(tipY)}l${String(-5 * dx - 3.5 * dy)} ${String(-5 * dy - 3.5 * dx)}h${String(7 * dy)}v${String(7 * dx)}z`;
  return [
    {
      name: "Up",
      box: { x: x - half, y: y - reach, width: across, height: arm },
      arrow: arrow(x, y - reach + 3, 0, -1),
    },
    {
      name: "Down",
      box: { x: x - half, y: y + half, width: across, height: arm },
      arrow: arrow(x, y + reach - 3, 0, 1),
    },
    {
      name: "Left",
      box: { x: x - reach, y: y - half, width: arm, height: across },
      arrow: arrow(x - reach + 3, y, -1, 0),
    },
    {
      name: "Right",
      box: { x: x + half, y: y - half, width: arm, height: across },
      arrow: arrow(x + reach - 3, y, 1, 0),
    },
  ];
})();

/** The middle column: its left edge and width, the stripes' tops, and the well Select and Start sit in. */
const MIDDLE = { x: 62, width: 48 } as const;
const STRIPES = [15, 23, 31] as const;
const STRIPE_HEIGHT = 5;
const WELL = { y: 46, height: 17 } as const;
const PILL = { width: 16, height: 6.5 } as const;
const PILLS: readonly { readonly name: "Select" | "Start"; readonly x: number }[] = [
  { name: "Select", x: 66 },
  { name: "Start", x: 90 },
];

/** A and B: the grey squares' size and top, and each square's left edge. */
const SQUARE = { size: 20, y: 34 } as const;
const ROUND_RADIUS = 7.5;
const ROUNDS: readonly { readonly name: "B" | "A"; readonly x: number }[] = [
  { name: "B", x: 117 },
  { name: "A", x: 141 },
];

/** Where the cord leaves the shell, through its strain relief. */
const RELIEF = { width: 10, height: 6 } as const;

function heldClass(held: number, name: ButtonName): string {
  return (held & Button[name]) === 0 ? "pad__button" : "pad__button pad__button--held";
}

/** A standard controller, as it looks, with the buttons in `held` pressed and lit. */
export function Controller({
  x,
  y,
  held,
}: {
  readonly x: number;
  readonly y: number;
  readonly held: number;
}) {
  const wellMiddle = WELL.y + WELL.height / 2;
  return (
    <g transform={`translate(${String(x)} ${String(y)})`}>
      <rect
        x={(PAD_WIDTH - RELIEF.width) / 2}
        y={-RELIEF.height + 2}
        {...RELIEF}
        rx="1.5"
        className="pad__relief"
      />
      <rect width={PAD_WIDTH} height={PAD_HEIGHT} rx="5" className="pad__shell" />
      <rect {...FACE} rx="3" className="pad__face" />

      <path d={CROSS_PATH} className="pad__cross" />
      {ARMS.map((arm) => (
        <g key={arm.name} className={heldClass(held, arm.name)}>
          <rect {...arm.box} className="pad__arm" />
          <path d={arm.arrow} className="pad__arrow" />
        </g>
      ))}
      <circle cx={CROSS.x} cy={CROSS.y} r="3.6" className="pad__dimple" />

      {STRIPES.map((top) => (
        <rect
          key={top}
          x={MIDDLE.x}
          y={top}
          width={MIDDLE.width}
          height={STRIPE_HEIGHT}
          rx="1"
          className="pad__grey"
        />
      ))}
      <rect x={MIDDLE.x} {...WELL} width={MIDDLE.width} rx="3" className="pad__grey" />
      {PILLS.map((pill) => (
        <g key={pill.name}>
          <text x={pill.x + PILL.width / 2} y={WELL.y - 3} className="pad__print">
            {pill.name.toUpperCase()}
          </text>
          <g className={heldClass(held, pill.name)}>
            <rect
              x={pill.x}
              y={wellMiddle - PILL.height / 2}
              {...PILL}
              rx={PILL.height / 2}
              className="pad__pill"
            />
          </g>
        </g>
      ))}

      {ROUNDS.map((round) => {
        const middle = round.x + SQUARE.size / 2;
        const centre = SQUARE.y + SQUARE.size / 2;
        return (
          <g key={round.name}>
            <rect
              x={round.x}
              y={SQUARE.y}
              width={SQUARE.size}
              height={SQUARE.size}
              rx="3"
              className="pad__grey"
            />
            <g className={heldClass(held, round.name)}>
              <circle cx={middle} cy={centre} r={ROUND_RADIUS} className="pad__round" />
            </g>
            <text
              x={round.x + SQUARE.size}
              y={SQUARE.y + SQUARE.size + 8}
              className="pad__print pad__print--letter"
            >
              {round.name}
            </text>
          </g>
        );
      })}
    </g>
  );
}
