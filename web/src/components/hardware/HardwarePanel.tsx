import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import type { Cartridge, FrameSnapshot } from "../../emulator";
import type { FrameTraffic } from "../../trace/traffic";
import { cycleAt, dollar } from "../../views/dies/die";
import { chipOf, viewName, viewOf, type ZoomStart, type ZoomView } from "../../views/hardware-zoom";
import { BOARD_WIDTH, boardFrame } from "../../views/motherboard";
import { stopBounds } from "../../views/netlist/lights";
import { SIGNALS } from "../../views/netlist/signals";
import { FIT, bringInto, type View } from "../../views/pan-zoom";
import type { Chip, CycleRoute } from "../../views/xray-model";
import { LAYOUT_KEYS, useSwitch } from "../use-layout";
import { ApuView } from "./ApuView";
import type { Tour } from "./BoardLights";
import { BoardView } from "./BoardView";
import { CartridgeView } from "./CartridgeView";
import type { ChipViewProps, HardwareInspector, PadsState } from "./chip-view";
import { CpuView } from "./CpuView";
import { GlueView } from "./GlueView";
import { MemoryView } from "./MemoryView";
import { NametableView } from "./NametableView";
import { PadView } from "./PadView";
import { PpuView } from "./PpuView";
import { SignalTour } from "./SignalTour";
import { PAD_ICON, TOUR_ICON, ZoomControls, ZoomSwitch } from "./use-pan-zoom";
import { usePartTooltip } from "./use-part-tooltip";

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
   * caption. Its cartridge slot is drawn empty.
   */
  readonly idle?: boolean;
  /** Fills the empty cartridge slot, while `idle`: offers the games to open. */
  readonly onFillSlot?: () => void;
  /** Whether the console's picture is beside the panel, cabled to the board's video jack. */
  readonly videoOut?: boolean;
  /** What floats over the panel, under its tooltips, but for while a tour's bar is there; it places itself. */
  readonly corner?: ReactNode;
}

/** A view open, and the rectangle it grew out of. */
interface Opened {
  readonly view: ZoomView;
  readonly start: ZoomStart;
}

function viewKey(view: ZoomView): string {
  return Object.values(view).join(":");
}

/** The view for `view`. */
function ChipView({ view, ...props }: ChipViewProps & { readonly view: ZoomView }) {
  switch (view.kind) {
    case "cpu":
      return <CpuView {...props} />;
    case "apu":
      return <ApuView {...props} initial={view.focus} />;
    case "ppu":
      return <PpuView {...props} />;
    case "cartridge":
      return <CartridgeView {...props} initial={view.focus} />;
    case "wram":
      return <MemoryView {...props} />;
    case "vram":
      return <NametableView {...props} />;
    case "glue":
      return <GlueView {...props} initial={view.focus} />;
    case "pad":
      return <PadView {...props} port={view.port} />;
  }
}

/**
 * The Hardware panel: the console's mainboard as a schematic, and each part
 * of it inside. Opening a part zooms into it, the part's view growing out of
 * its rectangle on the board: its functional blocks, lit by the selected
 * cycle, and their registers. A breadcrumb, or Escape, goes back out.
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
}: HardwarePanelProps) {
  const [path, setPath] = useState<readonly Opened[]>([]);
  const [returnTo, setReturnTo] = useState<Chip>();
  const zoomRef = useRef<HTMLDivElement>(null);
  const [boardView, setBoardView] = useState<View>(FIT);
  const [controllers, toggleControllers] = useSwitch(LAYOUT_KEYS.controllers, false);
  const open = path.at(-1);
  const { hovered, partProps, explain, hide, dismiss, tooltip } = usePartTooltip();
  const [tour, setTour] = useState<Tour>();
  const index = selected ?? snapshot.events.count - 1;

  const reading = useMemo(
    () => (open === undefined ? undefined : inspector.chipsAt(index)),
    [open, inspector, index],
  );
  const cycle = useMemo(
    () => cycleAt(snapshot, index, inspector.opcodes),
    [snapshot, index, inspector.opcodes],
  );

  const key = path.map((step) => viewKey(step.view)).join("/");
  useEffect(() => {
    if (key !== "") {
      zoomRef.current?.focus();
    }
  }, [key]);

  /** Goes to a stop of a signal's tour, moving a zoomed board to show it. */
  const follow = (next: Tour) => {
    setTour(next);
    const frame = boardFrame(controllers);
    const { x, y, width, height } = stopBounds(next.signal.stops[next.stop]?.places ?? []);
    const at = (left: number, top: number) => ({
      x: left / BOARD_WIDTH,
      y: (top - frame.top) / frame.height,
    });
    setBoardView(bringInto(boardView, at(x, y), at(x + width, y + height)));
  };
  const toggleTour = () => {
    const [signal] = SIGNALS;
    if (tour !== undefined || signal === undefined) {
      setTour(undefined);
    } else {
      follow({ signal, stop: 0 });
    }
  };
  const zoomIn = (view: ZoomView, start: ZoomStart) => {
    dismiss();
    setTour(undefined);
    setReturnTo(undefined);
    setPath([...path, { view, start }]);
  };
  const closeTo = (depth: number) => {
    dismiss();
    const closed = path[depth];
    setReturnTo(depth === 0 && closed !== undefined ? chipOf(closed.view) : undefined);
    setPath(path.slice(0, depth));
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || (path.length === 0 && tour === undefined)) {
      return;
    }
    event.preventDefault();
    if (dismiss()) {
      return;
    }
    if (tour !== undefined) {
      setTour(undefined);
    } else {
      closeTo(path.length - 1);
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

  const style =
    open === undefined
      ? undefined
      : ({
          "--from-x": open.start.x,
          "--from-y": open.start.y,
          "--from-scale-x": open.start.scaleX,
          "--from-scale-y": open.start.scaleY,
        } as CSSProperties);

  return (
    <section className="panel xray" aria-label="Hardware" onKeyDown={onKeyDown} data-tooltip-frame>
      {open !== undefined && (
        <nav aria-label="Zoom" className="xray__crumbs">
          <ol>
            <li>
              <button
                type="button"
                onClick={() => {
                  closeTo(0);
                }}
              >
                Board
              </button>
            </li>
            {path.map((step, depth) => (
              <li key={viewKey(step.view)}>
                {depth === path.length - 1 ? (
                  <span aria-current="page">{viewName(step.view)}</span>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      closeTo(depth + 1);
                    }}
                  >
                    {viewName(step.view)}
                  </button>
                )}
              </li>
            ))}
          </ol>
        </nav>
      )}
      <figure className={open === undefined ? "xray__figure xray__figure--board" : "xray__figure"}>
        <div
          key={key}
          ref={zoomRef}
          tabIndex={open === undefined ? undefined : -1}
          className={
            open !== undefined
              ? "xray__zoom xray__zoom--in"
              : returnTo !== undefined
                ? "xray__zoom xray__zoom--out"
                : "xray__zoom"
          }
          style={style}
        >
          {open === undefined ? (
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
              onOpen={(chip, start) => {
                zoomIn(viewOf(chip), start);
              }}
              focusChip={returnTo}
              empty={idle}
              onFillSlot={onFillSlot}
              videoOut={videoOut}
              view={boardView}
              onView={setBoardView}
              controllers={controllers}
            />
          ) : (
            reading?.kind === "read" && (
              <ChipView
                view={open.view}
                snapshot={snapshot}
                traffic={traffic}
                cartridge={cartridge}
                pads={pads}
                chips={reading.chips}
                cycle={cycle}
                inspector={inspector}
                partProps={partProps}
                hovered={hovered}
                onZoom={zoomIn}
              />
            )
          )}
          {open === undefined && tour !== undefined && (
            <SignalTour
              tour={tour}
              onTour={follow}
              onClose={() => {
                setTour(undefined);
              }}
            />
          )}
          {open === undefined && (
            <ZoomControls
              view={boardView}
              onView={setBoardView}
              switches={
                <>
                  <ZoomSwitch
                    on={tour !== undefined}
                    onToggle={toggleTour}
                    label="Signal tour"
                    icon={TOUR_ICON}
                  />
                  <ZoomSwitch
                    on={controllers}
                    onToggle={toggleControllers}
                    label="Controllers"
                    icon={PAD_ICON}
                  />
                </>
              }
            />
          )}
        </div>
        {!idle && <figcaption className="xray__caption">{caption()}</figcaption>}
      </figure>
      {tour === undefined && corner}
      {tooltip}
    </section>
  );
}
