import { useEffect, useRef, type PointerEvent } from "react";

interface PixelCanvasProps {
  readonly width: number;
  readonly height: number;
  /** The picture, `width` × `height` RGBA. */
  readonly pixels: Uint8ClampedArray<ArrayBuffer>;
  readonly label: string;
  readonly className?: string;
  /** The pixel under the pointer, in the picture's coordinates, or undefined as it leaves. */
  readonly onPoint?: (pixel: { readonly x: number; readonly y: number } | undefined) => void;
}

/** A picture drawn into a canvas, pixel for pixel, scaled by the stylesheet. */
export function PixelCanvas({
  width,
  height,
  pixels,
  label,
  className,
  onPoint,
}: PixelCanvasProps) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const context = ref.current?.getContext("2d");
    if (context === null || context === undefined) {
      return;
    }
    context.putImageData(new ImageData(pixels, width, height), 0, 0);
  }, [pixels, width, height]);

  const point = (event: PointerEvent<HTMLCanvasElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    if (box.width === 0 || box.height === 0) {
      return;
    }
    onPoint?.({
      x: Math.min(
        width - 1,
        Math.max(0, Math.floor(((event.clientX - box.left) / box.width) * width)),
      ),
      y: Math.min(
        height - 1,
        Math.max(0, Math.floor(((event.clientY - box.top) / box.height) * height)),
      ),
    });
  };

  return (
    <canvas
      ref={ref}
      width={width}
      height={height}
      role="img"
      aria-label={label}
      className={["pixels", className].filter((name) => name !== undefined).join(" ")}
      onPointerMove={onPoint === undefined ? undefined : point}
      onPointerLeave={
        onPoint === undefined
          ? undefined
          : () => {
              onPoint(undefined);
            }
      }
    />
  );
}
