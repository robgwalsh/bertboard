import type { BoardDiagram, DiagramChip } from "../../boards/types";
import type { Tap } from "../../boards/types";
import {
  DIAGRAM_HEIGHT,
  DIAGRAM_WIDTH,
  layoutBoard,
  signalName,
  type PlacedChip,
} from "../../views/board-diagram";
import type { PartInfo } from "../../views/hardware-parts";
import type { PartProps } from "../hardware/use-part-tooltip";

/** What a kind of part is, in words. */
const KIND_NAMES: Readonly<Record<DiagramChip["kind"], string>> = {
  "prg-rom": "Program ROM",
  "chr-rom": "Tile ROM (CHR-ROM)",
  "chr-ram": "Tile RAM (CHR-RAM)",
  "prg-ram": "Work RAM on the cartridge",
  battery: "Battery",
  mapper: "Banking chip",
  logic: "Logic chip",
  cic: "Lockout",
  audio: "Sound chip",
};

/** A part's tooltip. */
export function chipInfo(chip: DiagramChip): PartInfo {
  return {
    name: chip.label,
    part: chip.size === "" ? KIND_NAMES[chip.kind] : `${KIND_NAMES[chip.kind]} · ${chip.size}`,
    paragraphs: [chip.note],
    facts: [],
  };
}

/** A tap's tooltip: the console signal the banking hardware is wired to, and on which pins. */
function tapInfo(tap: Tap): PartInfo {
  return {
    name: signalName(tap.signal),
    part: tap.pins,
    paragraphs: [
      "A signal from the cartridge connector that the banking hardware listens to or drives.",
    ],
    facts: [],
  };
}

/** A pin's size. */
const PIN = 3;

/** Pins along a part's edges: two rows on a long package, four sides on a square one. */
function Pins({ placed }: { readonly placed: PlacedChip }) {
  const { x, y, width, height } = placed;
  /** Where the pins of a side `length` long go, as offsets along it. */
  const along = (length: number) => {
    const count = Math.max(2, Math.floor(length / 10));
    return Array.from({ length: count }, (_, index) => (length / count) * (index + 0.5) - PIN / 2);
  };
  const pins = along(width).flatMap((offset) => [
    { x: x + offset, y: y - PIN },
    { x: x + offset, y: y + height },
  ]);
  if (placed.package === "square") {
    pins.push(
      ...along(height).flatMap((offset) => [
        { x: x - PIN, y: y + offset },
        { x: x + width, y: y + offset },
      ]),
    );
  }
  return (
    <g className="pcb__pins">
      {pins.map((pin) => (
        <rect key={`${String(pin.x)},${String(pin.y)}`} {...pin} width={PIN} height={PIN} />
      ))}
    </g>
  );
}

interface BoardDiagramViewProps {
  readonly diagram: BoardDiagram;
  /** The board's name, for the drawing's accessible name. */
  readonly name: string;
  /** Explains each part while the pointer is on it. */
  readonly partProps: PartProps;
  /** Called with the part the pointer comes onto, and with undefined when it leaves. */
  readonly onTrace: (chip: DiagramChip | undefined) => void;
  /** The parts lit, while something on the board or its maps is pointed at. */
  readonly lit: ReadonlySet<DiagramChip> | undefined;
}

/**
 * A cartridge board, drawn from its description: the parts in their zones,
 * the buses' traces, the signals the banking chip taps, and the connector.
 * Pointing at a part explains it, and lights it (and, beside the drawing,
 * the slices of the memory maps it is behind).
 */
export function BoardDiagramView({
  diagram,
  name,
  partProps,
  onTrace,
  lit,
}: BoardDiagramViewProps) {
  const layout = layoutBoard(diagram);
  const { board, tab } = layout;
  return (
    <svg
      className={lit === undefined ? "pcb" : "pcb pcb--tracing"}
      viewBox={`0 0 ${String(DIAGRAM_WIDTH)} ${String(DIAGRAM_HEIGHT)}`}
      role="img"
      aria-label={`The ${name} board`}
    >
      <rect
        className="pcb__tab"
        x={tab.x}
        y={tab.y - 4}
        width={tab.width}
        height={tab.height + 4}
        rx={6}
      />
      <rect className="pcb__board" {...board} rx={14} />
      {layout.fingers.map((finger) => (
        <rect
          key={finger.x}
          className={`pcb__finger tone--${finger.tone}`}
          x={finger.x}
          y={finger.y}
          width={finger.width}
          height={finger.height}
          rx={1}
        />
      ))}
      <g className="pcb__traces">
        {layout.traces.map((trace) => {
          const path = (
            <path
              className={`pcb__trace pcb__trace--${trace.kind} tone--${trace.tone}`}
              d={trace.d}
            />
          );
          return trace.tap === undefined ? (
            <g key={trace.d}>{path}</g>
          ) : (
            <g
              key={trace.d}
              aria-label={`${signalName(trace.tap.signal)}: ${trace.tap.pins}`}
              {...partProps(`tap:${trace.d}`, tapInfo(trace.tap))}
            >
              {path}
              <path className="pcb__trace-hit" d={trace.d} />
            </g>
          );
        })}
      </g>
      {layout.chips.map((placed) => {
        const { chip } = placed;
        const key = `${chip.kind}:${chip.label}:${String(placed.x)},${String(placed.y)}`;
        const explained = partProps(key, chipInfo(chip));
        return (
          <g
            key={key}
            className={[
              "pcb__chip",
              `pcb__chip--${placed.package}`,
              `tone--${placed.tone}`,
              lit?.has(chip) === true && "pcb__chip--lit",
            ]
              .filter((name) => name !== false)
              .join(" ")}
            aria-label={`${chip.label}${chip.size === "" ? "" : `, ${chip.size}`}`}
            {...explained}
            onPointerEnter={(event) => {
              explained.onPointerEnter?.(event);
              onTrace(chip);
            }}
            onPointerLeave={(event) => {
              explained.onPointerLeave?.(event);
              onTrace(undefined);
            }}
          >
            <Pins placed={placed} />
            <rect
              className="pcb__body"
              x={placed.x}
              y={placed.y}
              width={placed.width}
              height={placed.height}
              rx={2}
            />
            <circle className="pcb__dot" cx={placed.x + 6} cy={placed.y + 6} r={2} />
            <text
              className="pcb__label"
              x={placed.x + placed.width / 2}
              y={placed.y + placed.height / 2 - 2}
            >
              {chip.label}
            </text>
            {chip.size !== "" && (
              <text
                className="pcb__size"
                x={placed.x + placed.width / 2}
                y={placed.y + placed.height / 2 + 11}
              >
                {chip.size}
              </text>
            )}
          </g>
        );
      })}
      <text className="pcb__edge" x={tab.x + 14} y={tab.y + 10}>
        CPU
      </text>
      <text className="pcb__edge pcb__edge--end" x={tab.x + tab.width - 14} y={tab.y + 10}>
        PPU
      </text>
      <text className="pcb__edge pcb__edge--middle" x={tab.x + tab.width / 2} y={tab.y + 10}>
        {String(diagram.connector)}-pin {diagram.connector === 72 ? "NES" : "Famicom"} connector
      </text>
    </svg>
  );
}
