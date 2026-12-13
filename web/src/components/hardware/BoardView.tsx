import { Fragment, useEffect, useMemo, useRef, type CSSProperties } from "react";
import type { Cartridge } from "../../emulator";
import { BUTTON_NAMES, Button } from "../../input/buttons";
import type { FrameTraffic } from "../../trace/traffic";
import type { Box, Tone } from "../../views/dies/die";
import { partInfo, passiveInfo, supportInfo, type SupportPart } from "../../views/hardware-parts";
import { zoomStart, type ZoomStart } from "../../views/hardware-zoom";
import { viewedStart, type View } from "../../views/pan-zoom";
import type { Passive } from "../../views/traced-board";
import {
  BOARD_WIDTH,
  boardFrame,
  CELLS_X,
  CELLS_Y,
  CELL_HEIGHT,
  CELL_STRIDE,
  CELL_WIDTH,
  CHIP_SHAPES,
  CRYSTAL,
  EXPANSION,
  EXPANSION_CONTACTS,
  FRONT_PANEL,
  JACKS,
  LIBRARY_SHELF,
  LINES_Y,
  LINE_STRIDE,
  LOGIC_CHIPS,
  NOTES_Y,
  NOTE_STRIDE,
  PASSIVES,
  isOverChip,
  PAD_HEIGHT,
  PAD_INSET,
  PAD_WIDTH,
  PAD_Y,
  PLAYER_Y,
  PLUGS,
  PORT_X,
  RF,
  VIDEO_CABLE,
  WIRE_SHAPES,
  notchPath,
  pinsPath,
  type LogicChip,
} from "../../views/motherboard";
import {
  columnName,
  isExtra,
  isMisread,
  padsView,
  readLabel,
  type PortView,
} from "../../views/pads-view";
import {
  WIRES,
  wireLoads,
  type BoardChip,
  type Chip,
  type CycleRoute,
  type Pad,
} from "../../views/xray-model";
import { cartridgeLayout, type CartridgePart } from "../../views/cartridge-board";
import { BoardArt } from "./BoardArt";
import { CartridgeArt, CartridgeChips, type OpenProps } from "./CartridgeBoard";
import { CartridgeSlot } from "./CartridgeSlot";
import { ChipPackage } from "./ChipPackage";
import { ConnectorBody } from "./ConnectorBody";
import { PassivePart } from "./TracedArt";
import { Controller } from "./Controller";
import { usePanZoom } from "./use-pan-zoom";
import { activation, type PartProps } from "./use-part-tooltip";
import type { PadsState } from "./chip-view";

/** The chips a cartridge brings, which {@link CartridgeChips} draws from the cartridge's board. */
const CARTRIDGE_CHIPS: ReadonlySet<BoardChip> = new Set(["prg", "chr", "mapper"]);

/** The console's own chips. */
const MAINBOARD_CHIPS = (Object.keys(CHIP_SHAPES) as BoardChip[]).filter(
  (chip) => !CARTRIDGE_CHIPS.has(chip),
);

/** The colour of each part of the cartridge that opens a view. */
const CARTRIDGE_TONES: Readonly<Record<CartridgePart, Tone>> = {
  prg: "cpu",
  chr: "ppu",
  mapper: "glue",
};

/** A connector's row of contacts, inside its mouth. */
function Contacts({ box, count }: { readonly box: Box; readonly count: number }) {
  const mouth = { x: box.x + 10, y: box.y + 18, width: box.width - 20, height: 14 };
  const pitch = mouth.width / count;
  return (
    <>
      <rect {...mouth} rx={2} className="mobo__mouth" />
      {Array.from({ length: count }, (_, index) => (
        <rect
          key={index}
          x={mouth.x + index * pitch + pitch / 2 - 2}
          y={mouth.y + 3}
          width={4}
          height={mouth.height - 6}
          className="mobo__contact"
        />
      ))}
    </>
  );
}

/**
 * The little cartridge board on the Board Library's shelf, in the shelf's
 * own units: its outline with the tab of gold fingers along its foot, a
 * tall program ROM, a character chip turned on its side, a small logic
 * chip, their rows of pins, a mounting hole and the traces between them.
 */
const SHELF_BOARD = {
  outline: "M10 8H58V46H52V53H16V46H10Z",
  fingers: "M18 49.5H50",
  chips: [
    { x: 14, y: 12, width: 14, height: 28 },
    { x: 36, y: 12, width: 16, height: 11 },
    { x: 40, y: 31, width: 9, height: 8 },
  ],
  pins: "M12.8 14V38M29.2 14V38M37.5 10.8H50.5M37.5 24.2H50.5M38.8 32.5V37.5M50.2 32.5V37.5",
  traces:
    "M19.2 47V40M23.4 47V40M27.6 47V43.5L31.5 39.6V21L34 18.5H36M40.2 47V39M44.4 47V39M48.6 47V44L53.5 39.1V28L50 24.5M44.5 31V24.5",
  hole: { cx: 13, cy: 43, r: 1.3 },
} as const;

/** A cartridge board on a shelf beside the slot, which opens the Board Library: every cartridge board. */
function LibraryShelf({ onOpen }: { readonly onOpen: () => void }) {
  const { x, y, width, height } = LIBRARY_SHELF;
  const middle = width / 2;
  return (
    <g
      className="library-shelf"
      role="button"
      tabIndex={0}
      aria-label="Board Library: every cartridge board"
      transform={`translate(${String(x)} ${String(y)})`}
      {...activation(onOpen)}
    >
      <rect width={width} height={height} rx="6" className="library-shelf__frame" />
      <path d={SHELF_BOARD.outline} className="library-shelf__board" />
      <path d={SHELF_BOARD.fingers} className="library-shelf__fingers" />
      <path d={SHELF_BOARD.traces} className="library-shelf__traces" />
      <path d={SHELF_BOARD.pins} className="library-shelf__pins" />
      {SHELF_BOARD.chips.map((chip) => (
        <rect
          key={`${String(chip.x)},${String(chip.y)}`}
          {...chip}
          rx="1"
          className="library-shelf__chip"
        />
      ))}
      <circle {...SHELF_BOARD.hole} className="library-shelf__hole" />
      <text x={middle} y={72} textAnchor="middle" className="library-shelf__name">
        BOARD
      </text>
      <text x={middle} y={85} textAnchor="middle" className="library-shelf__name">
        LIBRARY ›
      </text>
    </g>
  );
}

/** A logic chip of the board's own, with its part number printed on it. */
function LogicPackage({ chip }: { readonly chip: LogicChip }) {
  return (
    <>
      <path d={pinsPath(chip)} className="mobo__pins" />
      <rect x={chip.x} y={chip.y} width={chip.width} height={chip.height} rx="2" />
      <path d={notchPath(chip)} className="mobo__notch" />
      <text x={chip.x + chip.width / 2} y={chip.y + chip.height / 2 + 3} className="mobo__print">
        {chip.label}
      </text>
    </>
  );
}

/** The small parts that explain themselves: the ceramic disc capacitors and the resistors. */
const EXPLAINED_PASSIVES = PASSIVES.filter(
  (passive) => passiveInfo(passive) !== undefined && !isOverChip(passive),
);
/** The small parts that stand on their legs over a chip, drawn after the chips as the photograph has them. */
const OVER_CHIPS = PASSIVES.filter(isOverChip);

const passiveKey = (passive: Passive) =>
  `${passive.kind}:${String(passive.x)},${String(passive.y)}`;

/** Small parts, each explaining itself on hover if it is of a kind that does; the others are only drawn. */
function SmallParts({
  passives,
  partProps,
}: {
  readonly passives: readonly Passive[];
  readonly partProps: PartProps;
}) {
  return (
    <>
      {passives.map((passive) => {
        const key = passiveKey(passive);
        const info = passiveInfo(passive);
        return info === undefined ? (
          <g key={key} aria-hidden="true">
            <PassivePart passive={passive} />
          </g>
        ) : (
          <g
            key={key}
            {...partProps(key, info)}
            className="mobo__part"
            role="img"
            aria-label={`${info.name}: ${info.part}`}
          >
            <PassivePart passive={passive} />
          </g>
        );
      })}
    </>
  );
}

/** The parts that explain themselves on hover but have no view to open. */
function SupportParts({ partProps }: { readonly partProps: PartProps }) {
  const part = (key: string, which: SupportPart) => {
    const info = supportInfo(which);
    return {
      ...partProps(key, info),
      className: "mobo__part",
      role: "img",
      "aria-label": `${info.name}: ${info.part}`,
    };
  };
  const middle = (box: Box) => box.x + box.width / 2;
  return (
    <>
      <g {...part("expansion", "expansion")}>
        <ConnectorBody box={EXPANSION} />
        <Contacts box={EXPANSION} count={EXPANSION_CONTACTS} />
        <text x={middle(EXPANSION)} y={EXPANSION.y + 12} className="mobo__print">
          EXPANSION PORT
        </text>
      </g>
      <g {...part("crystal", "crystal")}>
        <rect {...CRYSTAL} rx={5} className="mobo__crystal" />
        <text
          x={middle(CRYSTAL)}
          y={CRYSTAL.y + CRYSTAL.height / 2 + 3}
          className="mobo__print mobo__print--dark"
        >
          21.47727
        </text>
      </g>
      {LOGIC_CHIPS.map((chip) =>
        chip.part === undefined ? (
          <g key={chip.label} className="mobo__logic" aria-hidden="true">
            <LogicPackage chip={chip} />
          </g>
        ) : (
          <g
            key={`${chip.label}:${String(chip.y)}`}
            {...part(`${chip.part}:${String(chip.y)}`, chip.part)}
          >
            <g className="mobo__logic">
              <LogicPackage chip={chip} />
            </g>
          </g>
        ),
      )}
      <g {...part("rf", "rf")}>
        <rect {...RF} rx="4" className="mobo__hit" />
      </g>
      <g {...part("panel", "panel")}>
        <rect {...FRONT_PANEL} rx="2" className="mobo__hit" />
      </g>
      {PLUGS.map((plug, index) => {
        const port = index === 0 ? "port1" : "port2";
        return (
          <g key={port} {...part(port, port)}>
            <rect {...plug} rx="2" className="mobo__hit" />
          </g>
        );
      })}
      <SmallParts passives={EXPLAINED_PASSIVES} partProps={partProps} />
    </>
  );
}

const NUMBER = new Intl.NumberFormat("en-US");

/** Seconds a dash takes to travel its pattern: busier wires flow faster. */
function flowSeconds(level: number): number {
  return 2.4 - 1.8 * level;
}

interface ReadCellsProps {
  readonly player: 1 | 2;
  readonly port: PortView;
  /** The left edge of the port's half of the zone. */
  readonly x: number;
  readonly selected: number | undefined;
  readonly onSelect: ((index: number) => void) | undefined;
}

/**
 * A port's reads this frame under the buttons' names, a cell each with the
 * bit it got (1: held), and the notes under them.
 */
function ReadCells({ player, port, x, selected, onSelect }: ReadCellsProps) {
  const left = x + CELLS_X;
  return (
    <g role="group" aria-label={`Player ${String(player)}'s reads`}>
      <g aria-hidden="true">
        {Array.from({ length: port.columns }, (_, column) => (
          <text
            key={column}
            x={left + column * CELL_STRIDE + CELL_WIDTH / 2}
            y={CELLS_Y + 8}
            textAnchor="middle"
            className="xray__read-name"
          >
            {columnName(column)}
          </text>
        ))}
      </g>
      {port.cells.map(({ read, line, column }) => {
        const cellX = left + column * CELL_STRIDE;
        const cellY = LINES_Y + line * LINE_STRIDE;
        const classes = [
          "xray__read",
          read.bit === 1 && "xray__read--set",
          isExtra(read) && "xray__read--extra",
          isMisread(read) && "xray__read--misread",
          read.index === selected && "xray__read--selected",
        ].filter((name) => name !== false);
        const select = () => {
          onSelect?.(read.index);
        };
        return (
          <g
            key={read.index}
            className={classes.join(" ")}
            role="button"
            tabIndex={0}
            aria-label={readLabel(read)}
            onClick={select}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                select();
              }
            }}
          >
            <title>Show this read in the trace (while paused)</title>
            <rect x={cellX} y={cellY} width={CELL_WIDTH} height={CELL_HEIGHT} rx="2" />
            <text
              x={cellX + CELL_WIDTH / 2}
              y={cellY + 9}
              textAnchor="middle"
              className="xray__read-bit"
            >
              {read.bit}
            </text>
          </g>
        );
      })}
      {port.notes.map((note, index) => (
        <text
          key={note.text}
          x={x + PAD_INSET}
          y={NOTES_Y + index * NOTE_STRIDE}
          className={note.warning ? "xray__warning" : "xray__note"}
        >
          {note.text}
        </text>
      ))}
    </g>
  );
}

const PADS: readonly { readonly pad: Pad; readonly port: 0 | 1 }[] = [
  { pad: "pad1", port: 0 },
  { pad: "pad2", port: 1 },
];

/** The buttons held in `held`, by name, in the order the pad reports them. */
function heldNames(held: number): string[] {
  return BUTTON_NAMES.filter((name) => (held & Button[name]) !== 0);
}

interface BoardViewProps {
  readonly traffic: FrameTraffic;
  readonly cartridge: Cartridge;
  /** The selected cycle's route, while paused. */
  readonly route: CycleRoute | undefined;
  readonly pads: PadsState;
  /** The event being looked at, to mark the controller read it is. */
  readonly selected: number | undefined;
  /** Looks at the event at `index`, as the trace does; undefined when nothing runs. */
  readonly onSelect: ((index: number) => void) | undefined;
  readonly partProps: PartProps;
  /** The part whose tooltip is showing. */
  readonly hovered: string | undefined;
  /** Opens `chip`, whose view grows out of `start`. */
  readonly onOpen: (chip: Chip, start: ZoomStart) => void;
  /** The part to give focus to once drawn: the one just closed. */
  readonly focusChip: Chip | undefined;
  /** Whether the slot is empty: the home page's console, with no game in it. */
  readonly empty: boolean;
  /** Offers the games to open, from the empty slot; undefined where nothing can. */
  readonly onFillSlot: (() => void) | undefined;
  /** Whether the console's picture is beside the board, so a cable runs to it from the video jack. */
  readonly videoOut: boolean;
  /** Opens the Board Library, from its shelf beside the slot; undefined where there is none. */
  readonly onOpenLibrary: (() => void) | undefined;
  /** How far in the board is zoomed, and where (the panel's, so it outlasts the board while a part is open). */
  readonly view: View;
  readonly onView: (view: View) => void;
  /** Whether the controllers are drawn, over the board, with their cords and reads. */
  readonly controllers: boolean;
}

/**
 * The console's mainboard as a schematic. Each wire glows with the bytes
 * that crossed it this frame; while paused, the selected cycle's route is
 * lit, with a packet on each wire it used. Pointing at a part, or focusing
 * it, explains what it is; opening it zooms into it.
 */
export function BoardView({
  traffic,
  cartridge,
  route,
  pads,
  selected,
  onSelect,
  partProps,
  hovered,
  onOpen,
  focusChip,
  empty,
  onFillSlot,
  videoOut,
  onOpenLibrary,
  view,
  onView,
  controllers,
}: BoardViewProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const panZoom = usePanZoom(svgRef, view, onView);
  const loads = wireLoads(traffic);
  const lit = new Set(route?.wires);
  const litChips = new Set(route?.chips);
  const summary = WIRES.filter((wire) => loads[wire].bytes > 0)
    .map((wire) => `${WIRE_SHAPES[wire].name}: ${NUMBER.format(loads[wire].bytes)}`)
    .join("; ");

  useEffect(() => {
    if (focusChip === undefined) {
      return;
    }
    const part = svgRef.current?.querySelector(`[data-chip="${focusChip}"]`);
    if (part instanceof SVGElement) {
      part.focus();
    }
  }, [focusChip]);

  const reads = padsView(pads.frame);
  const frame = boardFrame(controllers);
  const layout = useMemo(() => cartridgeLayout(cartridge), [cartridge]);

  /**
   * What makes `chip` a part: lit, explained on hover and focus, and opened
   * on a click. `block` is its class: a chip's package, or a pad.
   */
  const chipProps = (
    chip: Chip,
    tone: Tone,
    label: string,
    box: Box,
    block: "xray__chip" | "pad" = "xray__chip",
  ) => {
    const info = partInfo(chip, cartridge);
    return {
      ...partProps(chip, info),
      ...activation(() => {
        const start = zoomStart({ ...box, y: box.y - frame.top }, BOARD_WIDTH, frame.height);
        onOpen(chip, viewedStart(start, view));
      }),
      className: [
        block,
        `tone--${tone}`,
        litChips.has(chip) && `${block}--lit`,
        hovered === chip && `${block}--hovered`,
      ]
        .filter((name) => name !== false)
        .join(" "),
      role: "button",
      tabIndex: 0,
      "aria-label": label,
      "data-chip": chip,
    };
  };

  const openProps: OpenProps = (part, box) => {
    const info = partInfo(part, cartridge);
    return chipProps(part, CARTRIDGE_TONES[part], `${info.name}: ${info.part}`, box);
  };

  return (
    <svg
      ref={svgRef}
      viewBox={`0 ${String(frame.top)} ${String(BOARD_WIDTH)} ${String(frame.height)}`}
      role="group"
      aria-label={`Bytes on each wire this frame. ${summary}.`}
      className={`xray__svg xray__svg--board ${panZoom.className}`}
      style={panZoom.style}
    >
      <defs>
        <filter id="xray-glow" x="-100%" y="-100%" width="300%" height="300%">
          <feGaussianBlur stdDeviation="3" />
        </filter>
      </defs>
      <BoardArt />
      {onOpenLibrary !== undefined && <LibraryShelf onOpen={onOpenLibrary} />}
      <SupportParts partProps={partProps} />
      <CartridgeSlot
        empty={empty}
        onFill={onFillSlot}
        partProps={partProps}
        loads={loads}
        signals={route?.signals ?? []}
      />
      {!empty && <CartridgeArt cartridge={cartridge} layout={layout} partProps={partProps} />}

      {WIRES.map((wire) => {
        const shape = WIRE_SHAPES[wire];
        const plugged = controllers ? shape.d : (shape.unplugged ?? shape.d);
        const d = empty ? (shape.empty ?? plugged) : plugged;
        const { level } = loads[wire];
        const style = {
          "--level": level,
          "--flow-seconds": `${String(flowSeconds(level))}s`,
        } as CSSProperties;
        return (
          <g key={wire} className={`xray__wire tone--${shape.tone}`}>
            <path d={d} className="xray__trace" />
            {level > 0 && <path d={d} className="xray__flow" style={style} />}
            {lit.has(wire) && <path d={d} className="xray__lit" />}
          </g>
        );
      })}

      {!empty && <CartridgeChips layout={layout} openProps={openProps} />}
      {MAINBOARD_CHIPS.map((chip) => {
        const shape = CHIP_SHAPES[chip];
        const part = partInfo(chip, cartridge);
        return (
          <g key={chip} {...chipProps(chip, shape.tone, `${part.name}: ${part.part}`, shape)}>
            <ChipPackage shape={shape} />
          </g>
        );
      })}
      <SmallParts passives={OVER_CHIPS} partProps={partProps} />

      {controllers &&
        PADS.map(({ pad, port }) => {
          const part = partInfo(pad, cartridge);
          const held = heldNames(pads.held[port]);
          const label = `${part.name}: ${part.part}${held.length > 0 ? `, holding ${held.join(", ")}` : ""}`;
          const x = PORT_X[port] + PAD_INSET;
          const box = { x, y: PAD_Y, width: PAD_WIDTH, height: PAD_HEIGHT };
          return (
            <Fragment key={pad}>
              <g {...chipProps(pad, "pads", label, box, "pad")}>
                <Controller x={x} y={PAD_Y} held={pads.held[port]} />
                <text x={x} y={PLAYER_Y} className="xray__title">
                  Player {port + 1}
                  <tspan className="xray__detail" dx="10">
                    {port === 0 ? "$4016" : "$4017"} · 4021
                  </tspan>
                </text>
              </g>
              <ReadCells
                player={port === 0 ? 1 : 2}
                port={reads.ports[port]}
                x={PORT_X[port]}
                selected={selected}
                onSelect={onSelect}
              />
            </Fragment>
          );
        })}

      {WIRES.map((wire) => {
        const { label, tone } = WIRE_SHAPES[wire];
        const { bytes } = loads[wire];
        if (bytes === 0) {
          return null;
        }
        return (
          <text
            key={wire}
            x={label.x}
            y={label.y}
            textAnchor={label.anchor}
            className={`xray__count tone--${tone}`}
          >
            {wire === "nmi" ? "/NMI" : NUMBER.format(bytes)}
          </text>
        );
      })}

      {[...lit].map((wire) => {
        const { packet, tone } = WIRE_SHAPES[wire];
        return (
          <g key={wire} className={`xray__packet tone--${tone}`}>
            <circle cx={packet.x} cy={packet.y} r="6" filter="url(#xray-glow)" />
            <circle cx={packet.x} cy={packet.y} r="3" className="xray__packet-core" />
          </g>
        );
      })}

      {videoOut && (
        <g className="video-cable" aria-hidden="true">
          <path d={VIDEO_CABLE} className="video-cable__line" data-video-out="" />
          <circle cx={JACKS.video.x} cy={JACKS.video.y} r="6" className="video-cable__plug" />
        </g>
      )}
    </svg>
  );
}
