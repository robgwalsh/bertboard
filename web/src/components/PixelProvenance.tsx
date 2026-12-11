import { useMemo, type CSSProperties } from "react";
import type { FrameSnapshot, Pixel, Rgb, SourceFile } from "../emulator";
import { PLATE_UNITS, plates, writerName, type Plate } from "../views/provenance-model";
import { useSession } from "./session-context";
import { ToolWindow } from "./ToolWindow";

/** A pixel picked on the console's screen, and what it was picked on. */
export interface Picked {
  readonly snapshot: FrameSnapshot;
  readonly pixel: Pixel;
  /** The program's source files, to name the code that wrote each byte. */
  readonly files: readonly SourceFile[];
}

interface PixelProvenanceProps {
  /** The pixel to explain, once one is picked. */
  readonly picked: Picked | undefined;
  /** Closes the window and stops picking pixels. */
  readonly onClose: () => void;
}

/** Pixels of a plate unit, before the plate is laid down. */
const UNIT = 9;
const PLATE_SIZE = PLATE_UNITS * UNIT;
/** Each plate's drawing, in pixels. Wide enough for the plate to slide sideways onto the needle. */
const DRAWING_WIDTH = 210;
const DRAWING_HEIGHT = 64;
/** Where the needle runs down each drawing, which the stylesheet reads as `--needle`. */
const NEEDLE_X = 110;
/** A plate is laid down by squashing it and leaning it back, as in an exploded drawing. */
const LEAN = Math.tan((40 * Math.PI) / 180);
const SQUASH = 0.45;

function rgb([red, green, blue]: Rgb): string {
  return `rgb(${String(red)} ${String(green)} ${String(blue)})`;
}

/** Where a point of a plate (in plate pixels) lands once the plate at `at` is laid down. */
function laid(a: number, b: number, at: Pixel): Pixel {
  return { x: at.x + a - LEAN * SQUASH * b, y: at.y + SQUASH * b };
}

/** One layer's plate, laid down so that the needle runs through its lit cell. */
function PlateDrawing({ plate }: { readonly plate: Plate }) {
  const lit = plate.cells.find((cell) => cell.lit);
  const centre =
    lit === undefined
      ? { a: PLATE_SIZE / 2, b: PLATE_SIZE / 2 }
      : { a: (lit.x + lit.size / 2) * UNIT, b: (lit.y + lit.size / 2) * UNIT };
  const at = {
    x: NEEDLE_X - centre.a + LEAN * SQUASH * centre.b,
    y: DRAWING_HEIGHT / 2 - SQUASH * centre.b,
  };
  return (
    <svg
      className="provenance__plate"
      viewBox={`0 0 ${String(DRAWING_WIDTH)} ${String(DRAWING_HEIGHT)}`}
      width={DRAWING_WIDTH}
      height={DRAWING_HEIGHT}
      aria-hidden="true"
    >
      <g
        transform={`translate(${String(at.x)} ${String(at.y)}) skewX(-40) scale(1 ${String(SQUASH)})`}
      >
        <rect className="provenance__ground" width={PLATE_SIZE} height={PLATE_SIZE} />
        {plate.cells.map(
          (cell) =>
            cell.colour !== undefined && (
              <rect
                key={`${String(cell.x)},${String(cell.y)}`}
                x={cell.x * UNIT}
                y={cell.y * UNIT}
                width={cell.size * UNIT}
                height={cell.size * UNIT}
                fill={rgb(cell.colour)}
              />
            ),
        )}
        {lit !== undefined && (
          <rect
            className="provenance__lit"
            x={lit.x * UNIT}
            y={lit.y * UNIT}
            width={lit.size * UNIT}
            height={lit.size * UNIT}
          />
        )}
      </g>
      {plate.cells.map((cell) => {
        if (cell.label === undefined) {
          return null;
        }
        // Drawn upright where the cell lands, as squashed text is unreadable.
        const point = laid((cell.x + cell.size / 2) * UNIT, (cell.y + cell.size / 2) * UNIT, at);
        return (
          <text
            key={`label ${String(cell.x)},${String(cell.y)}`}
            className="provenance__label"
            x={point.x}
            y={point.y}
          >
            {cell.label}
          </text>
        );
      })}
    </svg>
  );
}

/**
 * View 08 of the concept canvas, a tool window the bar's Pixel Provenance
 * switch opens: the pixel picked on the console's screen, its colour pulled
 * apart into the layers of the PPU's work that decided it, from the picture
 * down to the pattern table, with a needle through the part of each that
 * mattered. Until a pixel is picked it says how to pick one.
 */
export function PixelProvenance({ picked, onClose }: PixelProvenanceProps) {
  return (
    <ToolWindow title="Pixel Provenance" className="provenance" onClose={onClose}>
      <p className="provenance__about">
        A needle runs down through every layer that decided a pixel's colour, from the picture to
        the pattern table. The PPU reports it, running the frame again with that pixel watched.
      </p>
      {picked === undefined ? (
        <p className="provenance__hint provenance__hint--pick">
          Click a pixel on the console's screen. While the game is paused, the arrow keys then move
          it.
        </p>
      ) : (
        <Layers {...picked} />
      )}
    </ToolWindow>
  );
}

/**
 * The layers under the picked pixel, top down. The PPU itself reports what
 * it did, by running the frame again with that pixel watched, so mid-frame
 * scrolling and bank switches are told as they happened.
 */
function Layers({ snapshot, pixel, files }: Picked) {
  const session = useSession();

  // Asked again for each new picture, as what is under the pixel changes.
  const explanation = useMemo(
    () => session.explainPixel(snapshot, pixel.x, pixel.y),
    [session, pixel, snapshot],
  );
  const stack =
    explanation.kind === "explained"
      ? plates(explanation.origin, snapshot.picture, session.palette)
      : undefined;

  const writer = (address: number | undefined): string | undefined => {
    const place = address === undefined ? undefined : session.vramWriter(address);
    return place === undefined
      ? undefined
      : writerName(place, session.placeName(place), session.locate(place), files);
  };

  return (
    <>
      {explanation.kind === "unknown" && <p className="provenance__hint">{explanation.reason}</p>}
      {stack !== undefined && (
        <ol
          className="provenance__stack"
          style={{ "--needle": `${String(NEEDLE_X)}px` } as CSSProperties}
          aria-label="The layers that decided the pixel, top down"
        >
          {stack.map((plate) => {
            const written = writer(plate.written);
            return (
              <li
                key={plate.id}
                className={
                  plate.decided
                    ? "provenance__layer"
                    : "provenance__layer provenance__layer--passed"
                }
              >
                <PlateDrawing plate={plate} />
                <div className="provenance__words">
                  <h3>{plate.title}</h3>
                  <p>{plate.detail}</p>
                  {written !== undefined && (
                    <p className="provenance__writer">Written by {written}</p>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </>
  );
}
