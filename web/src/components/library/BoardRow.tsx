import { memo, useEffect, useRef, useState } from "react";
import type { BoardEntry, DiagramChip, MapWindow, Region } from "../../boards/types";
import type { BankWindows } from "../../emulator";
import { partsOfWindow, type MapSide } from "../../views/board-diagram";
import { usePartTooltip } from "../hardware/use-part-tooltip";
import { BoardDiagramView } from "./BoardDiagramView";
import { MemoryMap } from "./MemoryMap";

const REGIONS: Readonly<Record<Region, string>> = {
  JP: "Japan",
  NA: "North America",
  PAL: "Europe and Australia",
  worldwide: "worldwide",
};

/** Who made a board, when and where, in one line. */
function provenance(entry: BoardEntry): string {
  const when = entry.year === undefined ? "" : `, from ${String(entry.year)}`;
  return `${entry.maker}${when} · ${REGIONS[entry.region]}`;
}

/** What the pointer is on: a part of the board, or a slice of one of its maps. */
type Traced =
  | { readonly kind: "chip"; readonly chip: DiagramChip }
  | { readonly kind: "window"; readonly side: MapSide; readonly window: MapWindow };

interface BoardRowProps {
  readonly entry: BoardEntry;
  readonly emulated: boolean;
  /** Whether the cartridge running is on this board. */
  readonly running: boolean;
  /** Where the running cartridge's windows point, if it is on this board. */
  readonly banks: BankWindows | undefined;
  /** Whether the library was opened at this board: it is marked and scrolled into view. */
  readonly asked: boolean;
}

/**
 * One board in the Board Library, in a row: its name and where it comes
 * from, its drawing, and its memory maps. Pointing at a part lights the slices of
 * the maps it is behind, and pointing at a slice lights the parts behind it,
 * so the drawing and the maps explain each other; on the board running, the
 * maps say which bank each switched slice shows now. The whole row opens
 * the board's page on the NESdev wiki in a new tab, which tells the rest.
 */
export const BoardRow = memo(function BoardRow({
  entry,
  emulated,
  running,
  banks,
  asked,
}: BoardRowProps) {
  const { partProps, tooltip } = usePartTooltip();
  const [traced, setTraced] = useState<Traced>();
  const rowRef = useRef<HTMLLIElement>(null);
  const { diagram } = entry;

  useEffect(() => {
    if (asked) {
      rowRef.current?.scrollIntoView({ block: "start" });
    }
  }, [asked]);

  const litChips =
    traced === undefined
      ? undefined
      : new Set(
          traced.kind === "chip"
            ? [traced.chip]
            : partsOfWindow(diagram, traced.side, traced.window),
        );
  const litWindows = (side: MapSide): ReadonlySet<MapWindow> | undefined => {
    if (traced === undefined) {
      return undefined;
    }
    if (traced.kind === "window") {
      return new Set(traced.side === side ? [traced.window] : []);
    }
    return new Set(
      diagram[side].filter((window) => partsOfWindow(diagram, side, window).includes(traced.chip)),
    );
  };
  const traceWindow = (side: MapSide) => (window: MapWindow | undefined) => {
    setTraced(window === undefined ? undefined : { kind: "window", side, window });
  };
  const live = (side: MapSide) => (banks === undefined ? {} : { live: { banks, side } });

  return (
    <li
      ref={rowRef}
      className={["board-row", running && "board-row--running", asked && "board-row--asked"]
        .filter((name) => name !== false)
        .join(" ")}
    >
      <a className="board-row__link" href={entry.wiki} target="_blank" rel="noreferrer">
        <div className="board-row__about">
          <h4 className="board-row__name">{entry.name}</h4>
          {entry.aka.length > 0 && <p className="board-row__aka">{entry.aka.join(" · ")}</p>}
          <p className="board-row__made">{provenance(entry)}</p>
          <p className="board-badges">
            <span className="board-badge">
              {entry.mappers.length === 1 ? "Mapper" : "Mappers"} {entry.mappers.join(", ")}
            </span>
            <span
              className={
                emulated ? "board-badge board-badge--emulated" : "board-badge board-badge--missing"
              }
            >
              {emulated ? "Emulated" : "Not yet emulated"}
            </span>
            {running && <span className="board-badge board-badge--running">Running now</span>}
          </p>
          <span className="board-row__wiki">
            On the NESdev wiki <span aria-hidden="true">↗</span>
          </span>
        </div>
        <div className="board-row__drawing">
          <BoardDiagramView
            diagram={diagram}
            name={entry.name}
            partProps={partProps}
            lit={litChips}
            onTrace={(chip) => {
              setTraced(chip === undefined ? undefined : { kind: "chip", chip });
            }}
          />
        </div>
        <div className="board-row__maps">
          <MemoryMap
            title="CPU, $6000–$FFFF"
            windows={diagram.cpu}
            start={0x6000}
            end={0x10000}
            lit={litWindows("cpu")}
            onTrace={traceWindow("cpu")}
            {...live("cpu")}
          />
          <MemoryMap
            title="PPU, $0000–$1FFF"
            windows={diagram.ppu}
            start={0x0000}
            end={0x2000}
            lit={litWindows("ppu")}
            onTrace={traceWindow("ppu")}
            {...live("ppu")}
          />
        </div>
      </a>
      {tooltip}
    </li>
  );
});
