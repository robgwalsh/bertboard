import { PICTURE_HEIGHT, PICTURE_WIDTH, type Pixel } from "../emulator";

/**
 * How wide the picture is when it is `height` pixels tall, keeping the
 * console's 256:240 shape, in whole pixels so it never overflows the height.
 */
export function pictureWidthFor(height: number): number {
  return Math.floor((Math.max(height, 0) * PICTURE_WIDTH) / PICTURE_HEIGHT);
}

/** Arrow keys move a picked pixel by one, or with Shift by a tile. */
const TILE = 8;

function clamp(value: number, highest: number): number {
  return Math.min(Math.max(value, 0), highest);
}

/** The picture's pixel at `offset` into a picture drawn `width` by `height` (in any unit). */
export function pixelAt(
  offset: { readonly x: number; readonly y: number },
  width: number,
  height: number,
): Pixel {
  const along = (at: number, length: number, pixels: number) =>
    length > 0 ? clamp(Math.floor((at / length) * pixels), pixels - 1) : 0;
  return { x: along(offset.x, width, PICTURE_WIDTH), y: along(offset.y, height, PICTURE_HEIGHT) };
}

/** `pixel` moved by the arrow key `key` (a tile with Shift), or undefined for any other key. */
export function movedPixel(pixel: Pixel, key: string, shift: boolean): Pixel | undefined {
  const step = shift ? TILE : 1;
  const [dx, dy] =
    {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    }[key] ?? [];
  if (dx === undefined || dy === undefined) {
    return undefined;
  }
  return {
    x: clamp(pixel.x + dx, PICTURE_WIDTH - 1),
    y: clamp(pixel.y + dy, PICTURE_HEIGHT - 1),
  };
}
