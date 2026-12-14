import {
  useEffect,
  useReducer,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import { localSettings } from "../../settings";
import { History } from "../../views/paint/history";
import { PAINTS, PALETTE, cssOf } from "../../views/paint/palette";
import type { Picture, Point } from "../../views/paint/picture";
import { MAX_SIZE, MIN_SIZE, sizeWithin } from "../../views/paint/strokes";
import { ZOOM_KEY } from "../../views/paint/view";
import { CloseButton } from "../CloseButton";
import { ConfirmDialog } from "../ConfirmDialog";
import { useFilePicker } from "../file-picker";
import { LAYOUT_KEYS } from "../use-layout";
import { PaintCanvas, type PaintCanvasHandle } from "./PaintCanvas";
import { ReadingFile, openPicture } from "./paint-files";
import type { Tool } from "./paint-stage";

/** The tools, in the toolbar's order, each with the key that picks it. */
const TOOLS: readonly { readonly tool: Tool; readonly label: string; readonly key: string }[] = [
  { tool: "brush", label: "Brush", key: "b" },
  { tool: "line", label: "Line", key: "l" },
  { tool: "fill", label: "Fill", key: "f" },
];

const TOOL_HINTS: Readonly<Record<Tool, string>> = {
  brush: "A square brush (B)",
  line: "A straight line at 0°, 45° or 90°; hold Shift for any angle (L)",
  fill: "Fill an area of one colour (F)",
};

/** How much of the photograph shows until the slider is moved, as a percentage. */
const PHOTO_PERCENT = 50;

/** The reading being painted. */
interface Painting {
  readonly name: string;
  readonly picture: Picture;
  readonly history: History;
  readonly file: ReadingFile;
  /** The history's step the file was last saved at. */
  readonly savedAt: number;
}

/** A question waiting for its answer. */
interface Question {
  readonly title: string;
  readonly text: string;
  readonly confirm: string;
  readonly run: () => void;
}

function storedPercent(): number {
  const stored = Number(localSettings.read(LAYOUT_KEYS.paintPhoto) ?? NaN);
  return Number.isFinite(stored) ? Math.min(100, Math.max(0, stored)) : PHOTO_PERCENT;
}

const sameSize = (a: { width: number; height: number }, b: { width: number; height: number }) =>
  a.width === b.width && a.height === b.height;

const sizeOf = (of: { width: number; height: number }) =>
  `${String(of.width)}×${String(of.height)}`;

interface BoardPaintProps {
  readonly onClose: () => void;
}

/**
 * Board Paint: the editor for a traced board's reading (`docs/board-paint.md`),
 * over the whole window. It opens the reading and the photograph that
 * `scripts/paint-board.sh BOARD export` writes, shows the photograph over the
 * reading, paints in the reading's own colours with a square brush, a line or
 * a fill, and saves the reading for `accept` to keep. Keys pressed in it are
 * its own; closing it with paint not saved asks first.
 */
export function BoardPaint({ onClose }: BoardPaintProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const questionRef = useRef<HTMLDialogElement>(null);
  const canvasRef = useRef<PaintCanvasHandle>(null);
  const [painting, setPainting] = useState<Painting>();
  const [photo, setPhoto] = useState<ImageBitmap>();
  const [tool, setTool] = useState<Tool>("brush");
  const [colour, setColour] = useState(PAINTS[1] ?? PAINTS[0] ?? 0);
  const [size, setSize] = useState(3);
  const [percent, setPercent] = useState(storedPercent);
  const [hover, setHover] = useState<Point>();
  const [zoom, setZoom] = useState("");
  const [notice, setNotice] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [question, setQuestion] = useState<Question>();
  // Counts the steps painted, undone and redone, so the toolbar follows the history.
  const [, stepped] = useReducer((steps: number) => steps + 1, 0);

  const history = painting?.history;
  const unsaved = painting !== undefined && painting.history.at !== painting.savedAt;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog !== null && !dialog.open) {
      // Escape is ours to answer, as closing may lose paint; React has no prop for this.
      dialog.setAttribute("closedby", "none");
      dialog.showModal();
    }
  }, []);

  useEffect(() => {
    if (!unsaved) {
      return undefined;
    }
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
    };
  }, [unsaved]);

  /** Asks before `run` if there is paint that was not saved. */
  const guarded = (what: Omit<Question, "run">, run: () => void) => {
    if (!unsaved) {
      run();
      return;
    }
    setQuestion({ ...what, run });
    if (questionRef.current?.open === false) {
      questionRef.current.showModal();
    }
  };

  const close = () => {
    guarded(
      {
        title: "Close without saving?",
        text: "The paint since the last save is lost.",
        confirm: "Close",
      },
      () => {
        dialogRef.current?.close();
        onClose();
      },
    );
  };

  const open = async (files: readonly File[]) => {
    setBusy(true);
    try {
      const opened = await Promise.all(files.map(openPicture));
      const readings = opened.filter((each) => "picture" in each);
      const photos = opened.filter((each) => "photo" in each);
      const [reading] = readings;
      const shot = photos[0]?.photo;
      if (readings.length > 1 || photos.length > 1) {
        setNotice("Open one reading and one photograph at a time.");
        return;
      }
      const under = reading?.picture ?? painting?.picture;
      if (shot !== undefined && under !== undefined && !sameSize(shot, under)) {
        setNotice(
          `The photograph is ${sizeOf(shot)} and the reading ${sizeOf(under)}: they must be the same size, as export writes them.`,
        );
        return;
      }
      const take = () => {
        if (reading !== undefined) {
          setPainting({
            name: reading.name,
            picture: reading.picture,
            history: new History(),
            file: new ReadingFile(),
            savedAt: 0,
          });
          setNotice(
            reading.inexact === 0
              ? undefined
              : `${reading.inexact.toLocaleString("en")} pixels of ${reading.name} were not one of the reading's colours and took the nearest.`,
          );
        }
        if (shot !== undefined) {
          setPhoto(shot);
        } else if (
          reading !== undefined &&
          photo !== undefined &&
          !sameSize(photo, reading.picture)
        ) {
          setPhoto(undefined);
        }
        if (under === undefined) {
          setNotice("That is the photograph. Now open the reading, reading.png.");
        }
      };
      if (reading === undefined) {
        take();
      } else {
        guarded(
          {
            title: "Open another reading?",
            text: "The paint since the last save is lost.",
            confirm: "Open it",
          },
          take,
        );
      }
    } catch {
      setNotice("Those could not be opened as pictures: open the PNG files that export writes.");
    } finally {
      setBusy(false);
    }
  };

  const picker = useFilePicker({
    accept: "image/png",
    label: "Open pictures",
    onPick: (files) => {
      void open(files.map((each) => each.file));
    },
  });

  const save = async () => {
    if (painting === undefined) {
      return;
    }
    setBusy(true);
    try {
      const how = await painting.file.save(painting.picture, painting.name);
      if (how === "cancelled") {
        return;
      }
      setPainting({ ...painting, savedAt: painting.history.at });
      setNotice(
        how === "written"
          ? `Saved ${painting.name}. Keep the paint with: sh scripts/paint-board.sh BOARD accept`
          : `Downloaded ${painting.name}: put it over the exported reading.png, then run accept.`,
      );
    } catch {
      setNotice("The reading could not be saved.");
    } finally {
      setBusy(false);
    }
  };

  const undo = () => {
    const rect = painting?.history.undo(painting.picture);
    if (rect !== undefined) {
      canvasRef.current?.repaint(rect);
      stepped();
    }
  };

  const redo = () => {
    const rect = painting?.history.redo(painting.picture);
    if (rect !== undefined) {
      canvasRef.current?.repaint(rect);
      stepped();
    }
  };

  const showPhoto = (next: number) => {
    setPercent(next);
    localSettings.write(LAYOUT_KEYS.paintPhoto, String(next));
  };

  const keyDown = (event: KeyboardEvent) => {
    if (questionRef.current?.open === true) {
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      close();
      return;
    }
    const key = event.key.toLowerCase();
    if (event.ctrlKey || event.metaKey) {
      if (key === "z" && !event.shiftKey) {
        undo();
      } else if (key === "y" || key === "z") {
        redo();
      } else if (key === "s") {
        void save();
      } else {
        return;
      }
      event.preventDefault();
      return;
    }
    if (event.altKey || event.target instanceof HTMLInputElement) {
      return;
    }
    const picked = TOOLS.find((each) => each.key === key);
    const paint = PAINTS[Number(key) - 1];
    if (picked !== undefined) {
      setTool(picked.tool);
    } else if (paint !== undefined) {
      setColour(paint);
    } else if (key === "[") {
      setSize(sizeWithin(size - 1));
    } else if (key === "]") {
      setSize(sizeWithin(size + 1));
    } else if (key === "+" || key === "=") {
      canvasRef.current?.zoom(ZOOM_KEY);
    } else if (key === "-") {
      canvasRef.current?.zoom(1 / ZOOM_KEY);
    } else if (key === "0") {
      canvasRef.current?.fit();
    } else {
      return;
    }
    event.preventDefault();
  };

  // A drop here is pictures for the editor, not a ROM for the page under it.
  const drop = (event: DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
    void open(Array.from(event.dataTransfer.files));
  };

  // A click on a key leaves the focus where it was, so Space still pans and the keys still paint.
  const keepFocus = (event: MouseEvent) => {
    if (event.target instanceof Element && event.target.closest("button") !== null) {
      event.preventDefault();
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="board-paint"
      aria-label="Board Paint"
      data-own-keys
      onClose={onClose}
      onCancel={(event) => {
        event.preventDefault();
      }}
      onKeyDown={keyDown}
      onDragOver={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
      onDrop={drop}
    >
      <div className="board-paint__bar" onMouseDown={keepFocus}>
        <h2 className="board-paint__title">Board Paint</h2>
        <div className="board-paint__group">
          {picker.input}
          <button type="button" disabled={busy} onClick={picker.pick}>
            Open pictures…
          </button>
          <button
            type="button"
            className={unsaved ? "button--primary" : undefined}
            disabled={busy || painting === undefined}
            title="Save the reading (Ctrl+S)"
            onClick={() => {
              void save();
            }}
          >
            Save
          </button>
        </div>
        <div className="board-paint__group" role="group" aria-label="Tool">
          {TOOLS.map((each) => (
            <button
              key={each.tool}
              type="button"
              className="board-paint__key"
              aria-pressed={tool === each.tool}
              title={TOOL_HINTS[each.tool]}
              onClick={() => {
                setTool(each.tool);
              }}
            >
              {each.label}
            </button>
          ))}
        </div>
        <div className="board-paint__group" role="group" aria-label="Colour">
          {PAINTS.map((index, each) => {
            const paint = PALETTE[index];
            return (
              paint !== undefined && (
                <button
                  key={paint.name}
                  type="button"
                  className="board-paint__key"
                  aria-pressed={colour === index}
                  title={`Paint ${paint.label.toLowerCase()} (${String(each + 1)}); Alt+click the picture to pick a colour from it`}
                  onClick={() => {
                    setColour(index);
                  }}
                >
                  <span className="board-paint__swatch" style={{ background: cssOf(paint) }} />
                  {paint.label}
                </button>
              )
            );
          })}
        </div>
        <label
          className="board-paint__field"
          title="The brush's and the line's thickness, in pixels ([ and ])"
        >
          Thickness
          <input
            type="number"
            min={MIN_SIZE}
            max={MAX_SIZE}
            value={size}
            onChange={(event) => {
              if (event.currentTarget.value !== "") {
                setSize(sizeWithin(event.currentTarget.valueAsNumber));
              }
            }}
          />
        </label>
        <label
          className="board-paint__field"
          title="How much of the photograph shows over the reading"
        >
          Photograph
          <input
            type="range"
            className="fader"
            min={0}
            max={100}
            value={percent}
            disabled={photo === undefined}
            onChange={(event) => {
              showPhoto(event.currentTarget.valueAsNumber);
            }}
          />
          <span className="board-paint__number">{String(percent)}%</span>
        </label>
        <div className="board-paint__group">
          <button
            type="button"
            className="board-paint__key"
            disabled={history?.canUndo !== true}
            title="Undo (Ctrl+Z)"
            onClick={undo}
          >
            Undo
          </button>
          <button
            type="button"
            className="board-paint__key"
            disabled={history?.canRedo !== true}
            title="Redo (Ctrl+Y)"
            onClick={redo}
          >
            Redo
          </button>
        </div>
        <div className="board-paint__group" role="group" aria-label="Zoom">
          <button
            type="button"
            className="board-paint__key"
            disabled={painting === undefined}
            aria-label="Zoom out"
            title="Zoom out (-)"
            onClick={() => canvasRef.current?.zoom(1 / ZOOM_KEY)}
          >
            −
          </button>
          <span className="board-paint__number">{painting === undefined ? "" : zoom}</span>
          <button
            type="button"
            className="board-paint__key"
            disabled={painting === undefined}
            aria-label="Zoom in"
            title="Zoom in (+)"
            onClick={() => canvasRef.current?.zoom(ZOOM_KEY)}
          >
            +
          </button>
          <button
            type="button"
            className="board-paint__key"
            disabled={painting === undefined}
            title="Show the whole board (0)"
            onClick={() => canvasRef.current?.fit()}
          >
            Fit
          </button>
        </div>
      </div>
      <CloseButton label="Close Board Paint" onClose={close} />
      <div className="board-paint__stage">
        {painting === undefined ? (
          <div className="board-paint__start">
            <p>
              Paint what the tracer misread of a board. Write the pictures with{" "}
              <code>sh scripts/paint-board.sh BOARD export</code>, then open{" "}
              <code>reading.png</code> and <code>photo.png</code> from{" "}
              <code>target/trace-board/paint/BOARD/</code> together, or drop them here.
            </p>
            <button type="button" className="button--primary" disabled={busy} onClick={picker.pick}>
              Open pictures…
            </button>
          </div>
        ) : (
          <PaintCanvas
            ref={canvasRef}
            picture={painting.picture}
            history={painting.history}
            tool={tool}
            colour={colour}
            size={size}
            opacity={percent / 100}
            photo={photo}
            onPainted={stepped}
            onPick={setColour}
            onHover={setHover}
            onZoom={setZoom}
          />
        )}
      </div>
      <div className="board-paint__foot">
        <p className="board-paint__notice" role="status">
          {busy ? "Working…" : notice}
        </p>
        {painting !== undefined && (
          <p className="board-paint__where">
            {painting.name}
            {unsaved ? " (not saved)" : ""} · {sizeOf(painting.picture)}
            {hover === undefined ? "" : ` · ${String(hover.x)}, ${String(hover.y)}`}
          </p>
        )}
        <p className="board-paint__hint">Wheel zooms · Space+drag or middle-drag pans</p>
      </div>
      <ConfirmDialog
        dialogRef={questionRef}
        title={question?.title ?? ""}
        text={question?.text ?? ""}
        keep="Keep painting"
        confirm={question?.confirm ?? ""}
        onConfirm={() => {
          question?.run();
        }}
      />
    </dialog>
  );
}
