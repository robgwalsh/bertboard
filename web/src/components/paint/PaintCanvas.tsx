import { memo, useEffect, useImperativeHandle, useRef, type Ref } from "react";
import type { History } from "../../views/paint/history";
import type { Picture, Rect } from "../../views/paint/picture";
import { PaintStage, type StageListener, type StageSettings } from "./paint-stage";

/** What the toolbar asks of the canvas. */
export interface PaintCanvasHandle {
  /** Zooms by `factor` about the middle. */
  readonly zoom: (factor: number) => void;
  /** Shows the whole picture. */
  readonly fit: () => void;
  /** Draws a part of the picture again, after an undo or redo changed its pixels. */
  readonly repaint: (rect: Rect) => void;
}

interface PaintCanvasProps extends StageSettings, StageListener {
  readonly ref: Ref<PaintCanvasHandle>;
  readonly picture: Picture;
  readonly history: History;
}

/**
 * The picture being painted: a canvas run by a {@link PaintStage}, made
 * again only for another picture. Its listeners must stay the same from draw
 * to draw, as the toolbar draws again with every move of the pointer.
 */
export const PaintCanvas = memo(function PaintCanvas({
  ref,
  picture,
  history,
  tool,
  colour,
  size,
  opacity,
  photo,
  onPainted,
  onPick,
  onHover,
  onZoom,
}: PaintCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<PaintStage>(undefined);
  const settingsRef = useRef<StageSettings>({ tool, colour, size, opacity, photo });

  useEffect(() => {
    settingsRef.current = { tool, colour, size, opacity, photo };
    stageRef.current?.set(settingsRef.current);
  }, [tool, colour, size, opacity, photo]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null) {
      return undefined;
    }
    const stage = new PaintStage(canvas, picture, history, settingsRef.current, {
      onPainted,
      onPick,
      onHover,
      onZoom,
    });
    stageRef.current = stage;
    canvas.focus();
    return () => {
      stage.dispose();
      stageRef.current = undefined;
    };
  }, [picture, history, onPainted, onPick, onHover, onZoom]);

  useImperativeHandle(
    ref,
    () => ({
      zoom: (factor) => stageRef.current?.zoom(factor),
      fit: () => stageRef.current?.fit(),
      repaint: (rect) => stageRef.current?.repaint(rect),
    }),
    [],
  );

  return (
    <canvas
      ref={canvasRef}
      className="board-paint__canvas"
      tabIndex={0}
      aria-label="The reading, to paint on"
    />
  );
});
