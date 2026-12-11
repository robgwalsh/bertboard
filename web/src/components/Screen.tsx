import { useEffect, useRef, type CSSProperties, type KeyboardEvent } from "react";
import { PICTURE_HEIGHT, PICTURE_WIDTH, type Pixel } from "../emulator";
import { movedPixel, pixelAt } from "../views/screen-size";

interface ScreenProps {
  readonly picture: Uint8ClampedArray<ArrayBuffer> | undefined;
  /** The picked pixel, marked on the picture while picking. */
  readonly picked: Pixel | undefined;
  /** Picks a pixel; undefined when nothing needs one, and the picture is only shown. */
  readonly onPick: ((pixel: Pixel) => void) | undefined;
  /**
   * Whether the arrow keys move the picked pixel. Off while the game runs,
   * as the arrows are its controller's pad then.
   */
  readonly arrowsPick: boolean;
}

/**
 * The console's picture, scaled up with crisp pixels. While a view needs a
 * pixel, a click on the picture picks one, and it is marked there.
 */
export function Screen({ picture, picked, onPick, arrowsPick }: ScreenProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const context = canvasRef.current?.getContext("2d");
    if (context == null || picture === undefined) {
      return;
    }
    context.putImageData(new ImageData(picture, PICTURE_WIDTH, PICTURE_HEIGHT), 0, 0);
  }, [picture]);

  const keyDown = (event: KeyboardEvent<HTMLCanvasElement>) => {
    if (onPick === undefined || !arrowsPick) {
      return;
    }
    const next = movedPixel(
      picked ?? { x: PICTURE_WIDTH / 2, y: PICTURE_HEIGHT / 2 },
      event.key,
      event.shiftKey,
    );
    if (next !== undefined) {
      // Handled here, so the page's controls leave the key alone.
      event.preventDefault();
      onPick(next);
    }
  };

  const marker =
    onPick === undefined || picked === undefined
      ? undefined
      : ({
          "--x": `${String((picked.x / PICTURE_WIDTH) * 100)}%`,
          "--y": `${String((picked.y / PICTURE_HEIGHT) * 100)}%`,
        } as CSSProperties);

  return (
    <div className={onPick === undefined ? "screen" : "screen screen--picking"}>
      <canvas
        ref={canvasRef}
        width={PICTURE_WIDTH}
        height={PICTURE_HEIGHT}
        role="img"
        tabIndex={onPick === undefined ? undefined : 0}
        aria-label={
          onPick === undefined
            ? "The console's picture"
            : "The console's picture: click a pixel to explain it; while paused, the arrow keys move it (Shift moves a tile)"
        }
        onClick={
          onPick === undefined
            ? undefined
            : (event) => {
                const box = event.currentTarget.getBoundingClientRect();
                onPick(
                  pixelAt(
                    { x: event.clientX - box.left, y: event.clientY - box.top },
                    box.width,
                    box.height,
                  ),
                );
              }
        }
        onKeyDown={keyDown}
      />
      {marker !== undefined && (
        <span className="screen__marker" style={marker} aria-hidden="true" />
      )}
    </div>
  );
}
