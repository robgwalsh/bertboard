import { memo } from "react";
import {
  BOARD_NUMBER,
  DIODE_ARRAYS,
  FRONT_PANEL,
  JACKS,
  barrelOf,
  JACK_RADIUS,
  MAINBOARD,
  MOUNTING_HOLES,
  PASSIVES,
  PLUGS,
  RF,
  RF_BOARD,
  RF_BLOBS,
  RF_GAPS,
  RF_PADS,
  RF_PARTS,
  SHIELD_HOLES,
  SHIELD_HOLE_RADIUS,
  STICKER,
  SOLDER_PADS,
  SOLDER_PAD_RADIUS,
} from "../../views/motherboard";
import { isCeramicDisc } from "../../views/traced-board";
import { TracedArt } from "./TracedArt";

/** A solder pad's radius on the RF modulator's board, and the size of the small parts mounted beside them. */
const RF_PAD_RADIUS = 2.2;

/**
 * The front panel's connector, a right-angled header, in fractions of its box
 * as the photograph has it: a housing that the cable's plug pushes into from
 * the board's edge, open at the back, where each pin comes up through a
 * plated hole and bends over into it; lips along its top and bottom; and a
 * latch rail down its outer face with a window beside each pin. Five pins,
 * with the place between the last two left empty.
 */
const PANEL = {
  /** The housing's outer face; the latch rail stands out beyond it. */
  face: 0.88,
  /** Where the open back ends and the housing's back wall begins, and its ridge. */
  back: 0.38,
  ridge: 0.43,
  /** How deep the lips are, top and bottom, of the box's height. */
  lip: 0.035,
  /** The latch rail's top and bottom, its windows' width and height. */
  rail: [0.095, 0.91],
  window: { width: 0.07, height: 0.04 },
  /** The plated holes' place across, and each pin's leg's thickness, of the box's height. */
  hole: 0.19,
  leg: 0.03,
  pins: [0.12, 0.28, 0.45, 0.62, 0.87],
} as const;
/** A plated hole's radius under the connector's pins. */
const PANEL_HOLE_RADIUS = 5.2;

/**
 * A controller port's header, a right-angled wire-to-board header, in
 * fractions of its box as the photograph has it from above: `u` along its
 * row, from pin 7's end to pin 1's, and `v` in from its face, where the
 * cable's plug pushes in, to its back. A cream shell, standing on a foot at
 * each end; the mouth, with five pins lying in it and a rib beside each of
 * the first four; a latch window in each end; a lower ledge in front of the
 * back; and seven solder joints along the back, between the feet.
 */
const HEADER = {
  shell: 0.8,
  foot: 0.07,
  mouth: { u: [0.2, 0.81], v: [0.03, 0.56] },
  windows: [0.05, 0.89],
  window: { width: 0.06, v: [0.27, 0.56] },
  pins: [0.255, 0.379, 0.505, 0.63, 0.756],
  pin: { width: 0.024, v: [0.16, 0.56] },
  ribs: [0.306, 0.43, 0.554, 0.679],
  rib: { width: 0.02, v: [0.37, 0.56] },
  /** The joints' place in, their pitch along the row, and their radius. */
  joints: 0.876,
  pitch: 0.1243,
  jointRadius: 2.4,
} as const;

/**
 * The two headers: P4 (controller I) facing the board's top edge, P5
 * (controller II) its right edge, pin 7 first on both; where each one's row
 * of joints starts, and how deep the header is in its box, measured on the
 * photograph (P5's box runs past its face).
 */
const HEADERS = [
  { box: PLUGS[0], facing: "up", first: 0.12, depth: 1 },
  { box: PLUGS[1], facing: "right", first: 0.137, depth: 0.88 },
] as const;

type Header = (typeof HEADERS)[number];

/** A controller port's header, drawn as the photograph shows it from above. */
function ControllerHeader({ header }: { readonly header: Header }) {
  const { box, facing, first, depth } = header;
  const point = (u: number, along: number): readonly [number, number] => {
    const v = along * depth;
    return facing === "up"
      ? [box.x + u * box.width, box.y + v * box.height]
      : [box.x + box.width - v * box.width, box.y + u * box.height];
  };
  const area = (u: readonly [number, number], v: readonly [number, number]) => {
    const [x0, y0] = point(u[0], v[0]);
    const [x1, y1] = point(u[1], v[1]);
    return {
      x: Math.min(x0, x1),
      y: Math.min(y0, y1),
      width: Math.abs(x1 - x0),
      height: Math.abs(y1 - y0),
    };
  };
  const across = (middle: number, width: number) =>
    [middle - width / 2, middle + width / 2] as const;
  const { shell, foot } = HEADER;
  const outline = [
    [0, 0],
    [1, 0],
    [1, 1],
    [1 - foot, 1],
    [1 - foot, shell],
    [foot, shell],
    [foot, 1],
    [0, 1],
  ] as const;
  return (
    <g className="mobo__plug">
      {Array.from({ length: 7 }, (_, index) => {
        const [cx, cy] = point(first + index * HEADER.pitch, HEADER.joints);
        return (
          <circle key={index} cx={cx} cy={cy} r={HEADER.jointRadius} className="mobo__plug-joint" />
        );
      })}
      <path
        className="mobo__plug-shell"
        d={`${outline.map(([u, v], index) => `${index === 0 ? "M" : "L"}${point(u, v).join(" ")}`).join("")}Z`}
      />
      <rect className="mobo__plug-ledge" {...area([foot, 1 - foot], [HEADER.mouth.v[1], shell])} />
      <rect className="mobo__plug-mouth" {...area(HEADER.mouth.u, HEADER.mouth.v)} />
      {HEADER.windows.map((u) => (
        <rect
          key={u}
          className="mobo__plug-window"
          {...area([u, u + HEADER.window.width], HEADER.window.v)}
        />
      ))}
      {HEADER.ribs.map((u) => (
        <rect
          key={u}
          className="mobo__plug-rib"
          {...area(across(u, HEADER.rib.width), HEADER.rib.v)}
        />
      ))}
      {HEADER.pins.map((u) => (
        <rect
          key={u}
          className="mobo__plug-pin"
          {...area(across(u, HEADER.pin.width), HEADER.pin.v)}
          rx={0.6}
        />
      ))}
    </g>
  );
}
const RF_PART = { length: 6, across: 2.6 } as const;

/** The front panel's connector, drawn as the photograph shows it from above. */
function PanelConnector() {
  const { x, y, width, height } = FRONT_PANEL;
  const across = (fraction: number) => x + width * fraction;
  const down = (fraction: number) => y + height * fraction;
  const lip = height * PANEL.lip;
  const leg = height * PANEL.leg;
  const [railTop, railBottom] = PANEL.rail;
  return (
    <g className="mobo__panel">
      <rect
        className="mobo__panel-open"
        x={x}
        y={y + lip}
        width={across(PANEL.back) - x}
        height={height - 2 * lip}
      />
      {PANEL.pins.map((pin) => (
        <g key={pin}>
          <circle
            cx={across(PANEL.hole)}
            cy={down(pin)}
            r={PANEL_HOLE_RADIUS}
            className="mobo__panel-hole"
          />
          <rect
            className="mobo__panel-leg"
            x={across(PANEL.hole)}
            y={down(pin) - leg / 2}
            width={across(PANEL.back) - across(PANEL.hole)}
            height={leg}
            rx={leg / 2}
          />
        </g>
      ))}
      <rect
        className="mobo__panel-rail"
        x={across(PANEL.face) - 1}
        y={down(railTop)}
        width={x + width - across(PANEL.face) + 1}
        height={down(railBottom) - down(railTop)}
        rx={1}
      />
      {PANEL.pins.map((pin) => (
        <rect
          key={pin}
          className="mobo__panel-window"
          x={across(PANEL.face)}
          y={down(pin) - (height * PANEL.window.height) / 2}
          width={width * PANEL.window.width}
          height={height * PANEL.window.height}
        />
      ))}
      <path
        className="mobo__panel-body"
        d={`M${String(x)} ${String(y)}H${String(across(PANEL.face))}V${String(y + height)}H${String(x)}v${String(-lip)}H${String(across(PANEL.back))}V${String(y + lip)}H${String(x)}Z`}
      />
      <rect
        className="mobo__panel-ridge"
        x={across(PANEL.back)}
        y={y + lip}
        width={across(PANEL.ridge) - across(PANEL.back)}
        height={height - 2 * lip}
      />
    </g>
  );
}

function Jack({ x, y, name }: { readonly x: number; readonly y: number; readonly name: string }) {
  return (
    <g className="mobo__jack">
      <rect {...barrelOf({ x, y })} className="mobo__jack-barrel" />
      <circle cx={x} cy={y} r={JACK_RADIUS} />
      <circle cx={x} cy={y} r={5} className="mobo__jack-hole" />
      <circle cx={x} cy={y} r={1.5} className="mobo__jack-pin" />
      <text x={x} y={y - JACK_RADIUS - 5} className="mobo__silk mobo__silk--middle">
        {name}
      </text>
    </g>
  );
}

/**
 * The parts of the mainboard that only make it look like one: the board,
 * its shield and copper, capacitors and resistors, connectors, printing, and
 * the RF modulator's box. They never change, so they are drawn once. The
 * ceramic disc capacitors are left to `BoardView`, which explains them.
 */
/** The small parts the art draws: all but the ceramic discs, which `BoardView` draws to explain them. */
const DRAWN_PASSIVES = PASSIVES.filter((passive) => !isCeramicDisc(passive.kind));

export const BoardArt = memo(function BoardArt() {
  return (
    <TracedArt
      drawing={MAINBOARD}
      pads={SOLDER_PADS}
      padRadius={SOLDER_PAD_RADIUS}
      passives={DRAWN_PASSIVES}
      between={
        <>
          {SHIELD_HOLES.map((hole) => (
            <circle
              key={`${String(hole.x)},${String(hole.y)}`}
              cx={hole.x}
              cy={hole.y}
              r={SHIELD_HOLE_RADIUS}
              className="mobo__hole"
            />
          ))}
          {MOUNTING_HOLES.map((hole) => (
            <circle
              key={`${String(hole.x)},${String(hole.y)}`}
              cx={hole.x}
              cy={hole.y}
              r={hole.r}
              className="mobo__hole mobo__hole--bare"
            />
          ))}
          <rect className="mobo__sticker" {...STICKER} rx={2} />
          <text
            x={STICKER.x + STICKER.width / 2}
            y={STICKER.y + STICKER.height / 2 + 5.5}
            className="mobo__sticker-text"
          >
            NTSC
          </text>
          <g className="mobo__board-number">
            <rect {...BOARD_NUMBER} />
            <text
              x={BOARD_NUMBER.x + BOARD_NUMBER.width / 2}
              y={BOARD_NUMBER.y + BOARD_NUMBER.height - 3.5}
            >
              07
            </text>
          </g>
        </>
      }
      over={
        <>
          {DIODE_ARRAYS.map((array) => (
            <rect key={array.y} className="mobo__diodes" {...array} rx={1} />
          ))}
          {HEADERS.map((header) => (
            <ControllerHeader key={header.facing} header={header} />
          ))}
          <PanelConnector />
          <rect className="mobo__rf" {...RF} rx={4} />
          <rect className="mobo__rf-board" {...RF_BOARD} rx={2} />
          <g className="mobo__rf-gaps">
            {RF_GAPS.map((d) => (
              <path key={d} d={d} />
            ))}
          </g>
          {RF_BLOBS.map(({ at: [x, y], width, height }) => (
            <rect
              key={`${String(x)},${String(y)}`}
              x={x - width / 2}
              y={y - height / 2}
              width={width}
              height={height}
              rx={Math.min(width, height) / 2}
              className="mobo__solder"
            />
          ))}
          {RF_PADS.map(([x, y]) => (
            <circle
              key={`${String(x)},${String(y)}`}
              cx={x}
              cy={y}
              r={RF_PAD_RADIUS}
              className="mobo__solder"
            />
          ))}
          {RF_PARTS.map(({ at: [x, y], vertical, colour }) => (
            <rect
              key={`${String(x)},${String(y)}`}
              x={x - (vertical ? RF_PART.across : RF_PART.length) / 2}
              y={y - (vertical ? RF_PART.length : RF_PART.across) / 2}
              width={vertical ? RF_PART.across : RF_PART.length}
              height={vertical ? RF_PART.length : RF_PART.across}
              rx={1}
              className={`mobo__rf-part mobo__rf-part--${colour}`}
            />
          ))}
          <text x={RF.x + 10} y={RF.y + 9} className="mobo__rf-name">
            RF MODULATOR
          </text>
          <Jack {...JACKS.video} name="VIDEO" />
          <Jack {...JACKS.audio} name="AUDIO" />
          <Jack {...JACKS.rf} name="RF" />
        </>
      }
    />
  );
});
