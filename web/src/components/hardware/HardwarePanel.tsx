import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Cartridge, FrameSnapshot } from "../../emulator";
import type { FrameTraffic } from "../../trace/traffic";
import { cycleAt, dollar } from "../../views/dies/die";
import { chipOf, viewName, viewOf, type ZoomView } from "../../views/hardware-zoom";
import { BOARD_INFO, partInfo } from "../../views/hardware-parts";
import { BOARD_WIDTH, boardFrame } from "../../views/motherboard";
import { stopBounds } from "../../views/netlist/lights";
import { FIT, bringInto, type View } from "../../views/pan-zoom";
import type { Chip, CycleRoute } from "../../views/xray-model";
import { useCrumbsSlot } from "../crumbs-slot";
import { LAYOUT_KEYS, useSwitch } from "../use-layout";
import type { Tour } from "./BoardLights";
import { BoardView } from "./BoardView";
import { CartridgeView } from "./CartridgeView";
import type { ChipViewProps, HardwareInspector, PadsState } from "./chip-view";
import { CpuRegisters } from "./CpuRegisters";
import { CpuView } from "./CpuView";
import { GlueView } from "./GlueView";
import { LiveDetails } from "./LiveDetails";
import { MaterialKey } from "./MaterialKey";
import { MemoryView } from "./MemoryView";
import { prepare } from "./metals";
import { NametableView } from "./NametableView";
import { ObjectMemory } from "./ObjectMemory";
import { PadView } from "./PadView";
import { PatternTables } from "./PatternTables";
import { PpuView } from "./PpuView";
import { SignalTour } from "./SignalTour";
import { PAD_ICON, ZoomControls, ZoomSwitch } from "./use-pan-zoom";
import { usePartTooltip, type Dock } from "./use-part-tooltip";
import { showsMoves, useZoomFlight, type Move } from "./use-zoom-flight";

export type { HardwareInspector, PadsState } from "./chip-view";

interface HardwarePanelProps {
  readonly traffic: FrameTraffic;
  readonly cartridge: Cartridge;
  readonly snapshot: FrameSnapshot;
  /** The selected cycle's route, while paused. */
  readonly route: CycleRoute | undefined;
  readonly pads: PadsState;
  /** The event being looked at, while paused. */
  readonly selected: number | undefined;
  /** Looks at the event at `index`, as the trace does; undefined when nothing runs. */
  readonly onSelect?: (index: number) => void;
  readonly inspector: HardwareInspector;
  /**
   * Whether nothing is running: the home page's console, switched on and
   * never run, so no data flows, there is nothing to pause and nothing to
   * caption. Its cartridge slot is drawn empty. Either way its parts are
   * explained in a dock at the window's right.
   */
  readonly idle?: boolean;
  /** Fills the empty cartridge slot, while `idle`: offers the games to open. */
  readonly onFillSlot?: () => void;
  /** Whether the console's picture is beside the panel, cabled to the board's video jack. */
  readonly videoOut?: boolean;
  /** What floats over the panel, under its tooltips, but for while a tour's bar is there; it places itself. */
  readonly corner?: ReactNode;
  /** The signal followed across the board, at one of its stops, if one is (the Learn dialog starts it). */
  readonly tour: Tour | undefined;
  /** Moves the tour to another stop or signal, or ends it. */
  readonly onTour: (tour: Tour | undefined) => void;
}

/** The board's tile memory, whose drawer shows the tiles in it. */
const TILES: Chip = "chr";
/** The board's PPU, whose drawer shows the sprites in its OAM. */
const PPU: Chip = "ppu";
/** The board's CPU, whose drawer shows its registers. */
const CPU: Chip = "cpu";

function viewKey(view: ZoomView): string {
  return Object.values(view).join(":");
}

/**
 * What the dock says of `view`, or of the board, while no part is pointed at:
 * on the board, the board itself; in a part, the part, or the last of its
 * units pointed at.
 */
function dockFor(view: ZoomView | undefined, cartridge: Cartridge): Dock {
  return view === undefined
    ? { resting: BOARD_INFO, lingers: false }
    : { resting: partInfo(chipOf(view), cartridge), lingers: true };
}

/** The view for `view`. */
function ChipView({ view, ...props }: ChipViewProps & { readonly view: ZoomView }) {
  switch (view.kind) {
    case "cpu":
      return <CpuView {...props} />;
    case "ppu":
      return <PpuView {...props} />;
    case "cartridge":
      return <CartridgeView {...props} />;
    case "wram":
      return <MemoryView {...props} />;
    case "vram":
      return <NametableView {...props} />;
    case "glue":
      return <GlueView {...props} />;
    case "pad":
      return <PadView {...props} port={view.port} />;
  }
}

/**
 * The Hardware panel: the console's mainboard as a schematic, and each part
 * of it inside. Opening a part flies into it, the board and the part's view
 * moving as one (`useZoomFlight`): its functional blocks, lit by the selected
 * cycle, each explained by a drawer with its registers. A breadcrumb (in the bar, when the page has one), or Escape, goes back out.
 */
export function HardwarePanel({
  traffic,
  cartridge,
  snapshot,
  route,
  pads,
  selected,
  onSelect,
  inspector,
  idle = false,
  onFillSlot,
  videoOut = false,
  corner,
  tour,
  onTour,
}: HardwarePanelProps) {
  const [open, setOpen] = useState<ZoomView>();
  const crumbsSlot = useCrumbsSlot();
  const [move, setMove] = useState<Move>();
  const [returnTo, setReturnTo] = useState<Chip>();
  const boardRef = useRef<HTMLDivElement>(null);
  const partRef = useRef<HTMLDivElement>(null);
  const [boardView, setBoardView] = useState<View>(FIT);
  const [controllers, toggleControllers] = useSwitch(LAYOUT_KEYS.controllers, false);
  const tips = usePartTooltip(dockFor(open, cartridge));
  const { hovered, shown, partProps, explain, hide, dismiss, tooltip } = tips;
  const index = selected ?? snapshot.events.count - 1;

  // The opened part drawn, if one is: the one open, or on the way back to the board the one closed.
  const view = open ?? move?.leaving;
  // The chips are read only for that, or for the drawers of the board's tile memory, PPU and CPU.
  const read = view !== undefined || shown === TILES || shown === PPU || shown === CPU;
  const reading = useMemo(
    () => (read ? inspector.chipsAt(index) : undefined),
    [read, inspector, index],
  );
  const cycle = useMemo(
    () => cycleAt(snapshot, index, inspector.opcodes),
    [snapshot, index, inspector.opcodes],
  );

  const key = open === undefined ? "" : viewKey(open);
  useEffect(() => {
    if (key !== "") {
      partRef.current?.focus();
    }
  }, [key]);

  // Each stop of a tour, wherever it was started, is shown on the board: a
  // part open goes back to it, and a zoomed board moves to show the stop.
  const [followed, setFollowed] = useState(tour);
  if (tour !== followed) {
    setFollowed(tour);
    if (tour !== undefined) {
      setOpen(undefined);
      setMove(undefined);
      const frame = boardFrame(controllers);
      const { x, y, width, height } = stopBounds(tour.signal.stops[tour.stop]?.places ?? []);
      const at = (left: number, top: number) => ({
        x: left / BOARD_WIDTH,
        y: (top - frame.top) / frame.height,
      });
      setBoardView(bringInto(boardView, at(x, y), at(x + width, y + height)));
    }
  }
  useZoomFlight(boardRef, partRef, move, () => {
    setMove(undefined);
  });
  // A part pointed at is likely to be opened, and is then ready.
  useEffect(() => {
    if (hovered !== undefined) {
      void prepare(hovered);
    }
  }, [hovered]);

  /** Goes to `next`, or the board, from or to its part `chip`: shown as a move, unless one is under way. */
  const goTo = (next: ZoomView | undefined, chip: Chip) => {
    dismiss();
    const scene = open === undefined ? boardRef : partRef;
    const place = scene.current?.getBoundingClientRect();
    setMove(
      move === undefined && place !== undefined && showsMoves()
        ? { leaving: open, place, chip }
        : undefined,
    );
    setOpen(next);
  };
  const zoomIn = (chip: Chip) => {
    onTour(undefined);
    setReturnTo(undefined);
    goTo(viewOf(chip), chip);
  };
  const zoomOut = () => {
    if (open !== undefined) {
      const chip = chipOf(open);
      setReturnTo(chip);
      goTo(undefined, chip);
    }
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || (open === undefined && tour === undefined)) {
      return;
    }
    event.preventDefault();
    if (dismiss()) {
      return;
    }
    if (tour !== undefined) {
      onTour(undefined);
    } else {
      zoomOut();
    }
  };

  const caption = () => {
    if (open === undefined) {
      return route?.text;
    }
    if (reading?.kind === "unknown") {
      return `The chips' state at this cycle could not be found: ${reading.reason}`;
    }
    if (selected === undefined) {
      return "Running: the chips as each frame ends. Pause to look at any cycle.";
    }
    const pc = cycle?.instruction?.before.pc;
    const when =
      pc === undefined
        ? `After cycle ${String(index + 1)} of this frame.`
        : `After the instruction at ${dollar(pc, 4)}, at cycle ${String(index + 1)} of this frame.`;
    return route === undefined ? when : `${when} ${route.text}`;
  };

  // In the bar while there is one, so that it is out of the drawing's way.
  const crumbs = open !== undefined && (
    <nav aria-label="Zoom" className="xray__crumbs">
      <ol>
        <li>
          <button type="button" onClick={zoomOut}>
            Board
          </button>
        </li>
        <li>
          <span aria-current="page">{viewName(open)}</span>
        </li>
      </ol>
    </nav>
  );

  return (
    <section
      className={move === undefined ? "panel xray" : "panel xray xray--moving"}
      aria-label="Hardware"
      onKeyDown={onKeyDown}
      data-tooltip-frame
    >
      {crumbsSlot === undefined ? crumbs : crumbsSlot !== null && createPortal(crumbs, crumbsSlot)}
      <figure className="xray__figure">
        {(open === undefined || move !== undefined) && (
          <div key="board" ref={boardRef} className="xray__zoom xray__zoom--board">
            <BoardView
              traffic={traffic}
              cartridge={cartridge}
              route={route}
              pads={pads}
              selected={selected}
              onSelect={onSelect}
              partProps={partProps}
              explain={explain}
              hide={hide}
              tour={tour}
              hovered={hovered}
              onOpen={zoomIn}
              focusChip={returnTo}
              empty={idle}
              onFillSlot={onFillSlot}
              videoOut={videoOut && move === undefined}
              view={boardView}
              onView={setBoardView}
              controllers={controllers}
            />
            {tour !== undefined && (
              <SignalTour
                tour={tour}
                onTour={onTour}
                onClose={() => {
                  onTour(undefined);
                }}
              />
            )}
            <ZoomControls
              view={boardView}
              onView={setBoardView}
              switches={
                <ZoomSwitch
                  on={controllers}
                  onToggle={toggleControllers}
                  label="Controllers"
                  icon={PAD_ICON}
                />
              }
            />
          </div>
        )}
        {view !== undefined && (
          <div key={viewKey(view)} ref={partRef} tabIndex={-1} className="xray__zoom">
            {reading?.kind === "read" && (
              <ChipView
                view={view}
                snapshot={snapshot}
                traffic={traffic}
                cartridge={cartridge}
                pads={pads}
                chips={reading.chips}
                cycle={cycle}
                inspector={inspector}
                tips={tips}
              />
            )}
          </div>
        )}
        {!idle && <figcaption className="xray__caption">{caption()}</figcaption>}
      </figure>
      {tour === undefined && corner}
      {tooltip}
      {/* The board's tile memory, PPU and CPU show what is in them. */}
      <LiveDetails
        tips={tips}
        details={(key) => {
          if (reading?.kind !== "read") {
            return undefined;
          }
          switch (key) {
            case TILES:
              return <PatternTables chips={reading.chips} palette={inspector.palette} />;
            case PPU:
              return (
                <ObjectMemory
                  ppu={reading.chips.ppu}
                  spritePatterns={reading.chips.spritePatterns}
                  palette={inspector.palette}
                />
              );
            case CPU:
              return (
                <CpuRegisters
                  cpu={reading.chips.cpu}
                  before={cycle?.instruction?.before}
                  name={inspector.placeName}
                  banks={snapshot.banks}
                />
              );
            default:
              return undefined;
          }
        }}
        resting={open === undefined && <MaterialKey />}
      />
    </section>
  );
}
