/**
 * The Board Paint tool's canvas at work: it shows the reading under the
 * photograph, zooms and pans, and turns the pointer's presses into brush
 * strokes, lines and fills on the picture. Plain DOM, so the picture is
 * painted and drawn without React drawing anything again.
 */

import { wheelFactor, type Size } from "../../views/pan-zoom";
import { Change, type History } from "../../views/paint/history";
import { NONE } from "../../views/paint/palette";
import {
  clipped,
  toRgba,
  union,
  type Picture,
  type Point,
  type Rect,
} from "../../views/paint/picture";
import { flood, segment, snapped, squareAt, stamp } from "../../views/paint/strokes";
import {
  bounded,
  fitted,
  pannedBy,
  pixelAt,
  zoomedAt,
  zoomLabel,
  type PaintView,
} from "../../views/paint/view";

/** What a press on the picture does. */
export type Tool = "brush" | "line" | "fill";

/** What the toolbar sets. */
export interface StageSettings {
  readonly tool: Tool;
  /** The palette index painted. */
  readonly colour: number;
  /** The brush's and the line's thickness, in pixels. */
  readonly size: number;
  /** How much of the photograph shows over the reading, from 0 to 1. */
  readonly opacity: number;
  readonly photo: ImageBitmap | undefined;
}

/** What the stage tells the toolbar. */
export interface StageListener {
  /** A stroke, line or fill was finished and is in the history. */
  readonly onPainted: () => void;
  /** A colour was picked from the picture. */
  readonly onPick: (colour: number) => void;
  /** The pointer is over this pixel of the picture, or off it. */
  readonly onHover: (at: Point | undefined) => void;
  /** The zoom changed. */
  readonly onZoom: (label: string) => void;
}

type Gesture =
  | { readonly kind: "pan"; x: number; y: number }
  | { readonly kind: "brush"; readonly change: Change; rect: Rect | undefined; last: Point }
  | { readonly kind: "line"; readonly from: Point; change: Change; rect: Rect | undefined };

function context(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const made = canvas.getContext("2d");
  if (made === null) {
    throw new Error("This browser cannot draw the picture.");
  }
  return made;
}

/** A picture being painted on a canvas, until it is disposed of. */
export class PaintStage {
  readonly #canvas: HTMLCanvasElement;
  readonly #drawing: CanvasRenderingContext2D;
  /** The reading in its colours, at its own size, kept in step with the picture. */
  readonly #reading: HTMLCanvasElement;
  readonly #readingDrawing: CanvasRenderingContext2D;
  readonly #picture: Picture;
  readonly #history: History;
  readonly #listener: StageListener;
  readonly #observer: ResizeObserver;
  readonly #stop = new AbortController();
  #settings: StageSettings;
  #place: Size = { width: 1, height: 1 };
  #view: PaintView | undefined;
  #hover: Point | undefined;
  #gesture: Gesture | undefined;
  #space = false;
  #frame: number | undefined;

  constructor(
    canvas: HTMLCanvasElement,
    picture: Picture,
    history: History,
    settings: StageSettings,
    listener: StageListener,
  ) {
    this.#canvas = canvas;
    this.#drawing = context(canvas);
    this.#picture = picture;
    this.#history = history;
    this.#settings = settings;
    this.#listener = listener;
    this.#reading = document.createElement("canvas");
    this.#reading.width = picture.width;
    this.#reading.height = picture.height;
    this.#readingDrawing = context(this.#reading);
    this.repaint({ x: 0, y: 0, width: picture.width, height: picture.height });

    this.#observer = new ResizeObserver(() => {
      this.#resize();
    });
    this.#observer.observe(canvas);
    this.#resize();

    const options = { signal: this.#stop.signal };
    canvas.addEventListener("pointerdown", this.#down, options);
    canvas.addEventListener("pointermove", this.#move, options);
    canvas.addEventListener("pointerup", this.#up, options);
    canvas.addEventListener("pointercancel", this.#up, options);
    canvas.addEventListener("pointerleave", this.#leave, options);
    canvas.addEventListener("wheel", this.#wheel, { ...options, passive: false });
    window.addEventListener("keydown", this.#key, options);
    window.addEventListener("keyup", this.#key, options);
  }

  /** Stops listening and drawing. */
  dispose(): void {
    this.#stop.abort();
    this.#observer.disconnect();
    if (this.#frame !== undefined) {
      cancelAnimationFrame(this.#frame);
    }
  }

  set(settings: StageSettings): void {
    this.#settings = settings;
    this.#request();
  }

  /** Zooms by `factor` about the middle of the canvas. */
  zoom(factor: number): void {
    this.#zoomAt({ x: this.#place.width / 2, y: this.#place.height / 2 }, factor);
  }

  /** Shows the whole picture. */
  fit(): void {
    this.#show(fitted(this.#place, this.#picture));
  }

  /** Draws a part of the picture again, after its pixels changed. */
  repaint(rect: Rect | undefined): void {
    const inside = rect === undefined ? undefined : clipped(this.#picture, rect);
    if (inside === undefined) {
      return;
    }
    this.#readingDrawing.putImageData(
      new ImageData(toRgba(this.#picture, inside), inside.width, inside.height),
      inside.x,
      inside.y,
    );
    this.#request();
  }

  #resize(): void {
    const width = Math.max(1, this.#canvas.clientWidth);
    const height = Math.max(1, this.#canvas.clientHeight);
    this.#place = { width, height };
    this.#canvas.width = Math.round(width * window.devicePixelRatio);
    this.#canvas.height = Math.round(height * window.devicePixelRatio);
    this.#show(
      this.#view === undefined
        ? fitted(this.#place, this.#picture)
        : bounded(this.#view, this.#place, this.#picture),
    );
  }

  #show(view: PaintView): void {
    this.#view = view;
    this.#listener.onZoom(zoomLabel(view));
    this.#request();
  }

  #zoomAt(at: Point, factor: number): void {
    if (this.#view !== undefined) {
      this.#show(zoomedAt(this.#view, this.#place, this.#picture, at, factor));
    }
  }

  #request(): void {
    this.#frame ??= requestAnimationFrame(() => {
      this.#frame = undefined;
      this.#draw();
    });
  }

  #draw(): void {
    const view = this.#view;
    if (view === undefined) {
      return;
    }
    const drawing = this.#drawing;
    const scale = view.scale * window.devicePixelRatio;
    drawing.setTransform(1, 0, 0, 1, 0, 0);
    drawing.clearRect(0, 0, this.#canvas.width, this.#canvas.height);
    // Zoomed in, a pixel is a hard square; zoomed out, many are averaged into one.
    drawing.imageSmoothingEnabled = view.scale < 1;
    drawing.setTransform(scale, 0, 0, scale, -view.x * scale, -view.y * scale);
    drawing.drawImage(this.#reading, 0, 0);
    const { photo, opacity, tool, size } = this.#settings;
    if (photo !== undefined && opacity > 0) {
      drawing.globalAlpha = opacity;
      drawing.drawImage(photo, 0, 0);
      drawing.globalAlpha = 1;
    }
    if (this.#hover !== undefined && this.#gesture?.kind !== "pan" && !this.#space) {
      // Where the next press lands: the brush's square, or the one pixel a fill starts from.
      const square = squareAt(this.#hover, tool === "fill" ? 1 : size);
      const line = 1 / view.scale;
      drawing.lineWidth = line;
      drawing.strokeStyle = "#000";
      drawing.strokeRect(
        square.x - line,
        square.y - line,
        square.width + line * 2,
        square.height + line * 2,
      );
      drawing.strokeStyle = "#fff";
      drawing.strokeRect(square.x, square.y, square.width, square.height);
    }
  }

  /** The picture's pixel under a pointer, which may be outside the picture. */
  #pixel(event: PointerEvent): Point {
    const box = this.#canvas.getBoundingClientRect();
    const view = this.#view ?? fitted(this.#place, this.#picture);
    return pixelAt(view, event.clientX - box.left, event.clientY - box.top);
  }

  #inside(at: Point): boolean {
    return at.x >= 0 && at.y >= 0 && at.x < this.#picture.width && at.y < this.#picture.height;
  }

  /** Draws the line being dragged out, in place of the one drawn for the pointer's last place. */
  #drawLine(gesture: Gesture & { kind: "line" }, to: Point, free: boolean): void {
    gesture.change.revert(this.#picture);
    const before = gesture.rect;
    gesture.change = new Change(this.#settings.colour);
    gesture.rect = segment(
      this.#picture,
      gesture.change,
      gesture.from,
      free ? to : snapped(gesture.from, to),
      this.#settings.size,
    );
    this.repaint(union(before, gesture.rect));
  }

  readonly #down = (event: PointerEvent): void => {
    if (this.#gesture !== undefined) {
      return;
    }
    this.#canvas.focus();
    if (event.button === 1 || (event.button === 0 && this.#space)) {
      // The middle button would otherwise start the browser's own scrolling.
      event.preventDefault();
      this.#canvas.setPointerCapture(event.pointerId);
      this.#gesture = { kind: "pan", x: event.clientX, y: event.clientY };
      this.#request();
      return;
    }
    if (event.button !== 0) {
      return;
    }
    const at = this.#pixel(event);
    const { tool, colour, size } = this.#settings;
    if (event.altKey) {
      const under = this.#inside(at)
        ? this.#picture.pixels[at.y * this.#picture.width + at.x]
        : undefined;
      if (under !== undefined && under !== NONE) {
        this.#listener.onPick(under);
      }
      return;
    }
    const change = new Change(colour);
    if (tool === "fill") {
      const rect = flood(this.#picture, change, at);
      this.#history.push(change, rect);
      this.repaint(rect);
      this.#listener.onPainted();
      return;
    }
    this.#canvas.setPointerCapture(event.pointerId);
    if (tool === "brush") {
      const rect = stamp(this.#picture, change, at, size);
      this.#gesture = { kind: "brush", change, rect, last: at };
      this.repaint(rect);
      return;
    }
    const gesture: Gesture & { kind: "line" } = { kind: "line", from: at, change, rect: undefined };
    this.#gesture = gesture;
    this.#drawLine(gesture, at, event.shiftKey);
  };

  readonly #move = (event: PointerEvent): void => {
    const at = this.#pixel(event);
    this.#hover = at;
    this.#listener.onHover(this.#inside(at) ? at : undefined);
    const gesture = this.#gesture;
    if (gesture?.kind === "pan" && this.#view !== undefined) {
      this.#show(
        pannedBy(
          this.#view,
          this.#place,
          this.#picture,
          event.clientX - gesture.x,
          event.clientY - gesture.y,
        ),
      );
      gesture.x = event.clientX;
      gesture.y = event.clientY;
    } else if (gesture?.kind === "brush") {
      const rect = segment(this.#picture, gesture.change, gesture.last, at, this.#settings.size);
      gesture.rect = union(gesture.rect, rect);
      gesture.last = at;
      this.repaint(rect);
    } else if (gesture?.kind === "line") {
      this.#drawLine(gesture, at, event.shiftKey);
    }
    this.#request();
  };

  readonly #up = (): void => {
    const gesture = this.#gesture;
    this.#gesture = undefined;
    if (gesture !== undefined && gesture.kind !== "pan") {
      this.#history.push(gesture.change, gesture.rect);
      this.#listener.onPainted();
    }
    this.#request();
  };

  readonly #leave = (): void => {
    if (this.#gesture === undefined) {
      this.#hover = undefined;
      this.#listener.onHover(undefined);
      this.#request();
    }
  };

  readonly #wheel = (event: WheelEvent): void => {
    event.preventDefault();
    const box = this.#canvas.getBoundingClientRect();
    this.#zoomAt(
      { x: event.clientX - box.left, y: event.clientY - box.top },
      wheelFactor(event.deltaY, event.deltaMode, event.ctrlKey),
    );
  };

  /** Space, held, turns a drag into a pan, unless it is being typed into a control. */
  readonly #key = (event: KeyboardEvent): void => {
    if (
      event.code !== "Space" ||
      (event.target instanceof HTMLElement &&
        event.target.closest("button, input, select") !== null)
    ) {
      return;
    }
    event.preventDefault();
    this.#space = event.type === "keydown";
    this.#canvas.style.cursor = this.#space ? "grab" : "";
    this.#request();
  };
}
