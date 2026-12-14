/**
 * How the Board Paint tool shows its picture: how many screen pixels each
 * of the picture's takes, and which part of it shows. A pixel editor zooms
 * far past where a drawing's view (`views/pan-zoom.ts`) stops, and counts in
 * the picture's pixels, so it has its own.
 */

import type { Size } from "../pan-zoom";
import type { Point } from "./picture";

/** A view of a picture in its place on the page. */
export interface PaintView {
  /** CSS pixels to one of the picture's. */
  readonly scale: number;
  /** The point of the picture, in its pixels, at the place's top left corner. */
  readonly x: number;
  readonly y: number;
}

/** The furthest in a picture is zoomed, in CSS pixels to one of its own. */
export const MAX_ZOOM = 40;

/** How much a zoom key zooms. */
export const ZOOM_KEY = 2;

/** The scale at which the whole picture fits its place. */
export function fitScale(place: Size, picture: Size): number {
  return Math.min(place.width / picture.width, place.height / picture.height);
}

/**
 * `view` kept in bounds: no further out than the whole picture fitted, no
 * further in than {@link MAX_ZOOM}, the picture filling the place where it is
 * larger and centred where it is smaller.
 */
export function bounded(view: PaintView, place: Size, picture: Size): PaintView {
  const least = fitScale(place, picture);
  const scale = Math.min(Math.max(view.scale, least), Math.max(MAX_ZOOM, least));
  const along = (at: number, room: number, length: number) => {
    const shown = room / scale;
    return shown >= length ? (length - shown) / 2 : Math.min(Math.max(at, 0), length - shown);
  };
  return {
    scale,
    x: along(view.x, place.width, picture.width),
    y: along(view.y, place.height, picture.height),
  };
}

/** The whole picture, fitted to and centred in its place. */
export function fitted(place: Size, picture: Size): PaintView {
  return bounded({ scale: 0, x: 0, y: 0 }, place, picture);
}

/** `view` zoomed by `factor` about the point `at` of its place, in CSS pixels, which stays where it is. */
export function zoomedAt(
  view: PaintView,
  place: Size,
  picture: Size,
  at: Point,
  factor: number,
): PaintView {
  const least = fitScale(place, picture);
  const scale = Math.min(Math.max(view.scale * factor, least), Math.max(MAX_ZOOM, least));
  return bounded(
    {
      scale,
      x: view.x + at.x / view.scale - at.x / scale,
      y: view.y + at.y / view.scale - at.y / scale,
    },
    place,
    picture,
  );
}

/** `view` with the picture dragged by `dx` and `dy` CSS pixels. */
export function pannedBy(
  view: PaintView,
  place: Size,
  picture: Size,
  dx: number,
  dy: number,
): PaintView {
  return bounded(
    { ...view, x: view.x - dx / view.scale, y: view.y - dy / view.scale },
    place,
    picture,
  );
}

/** The picture's pixel under a point of the place, in CSS pixels; it may lie outside the picture. */
export function pixelAt(view: PaintView, x: number, y: number): Point {
  return { x: Math.floor(view.x + x / view.scale), y: Math.floor(view.y + y / view.scale) };
}

/** The view's zoom as a percentage of one screen pixel to a pixel, such as "800%". */
export function zoomLabel(view: PaintView): string {
  return `${String(Math.round(view.scale * 100))}%`;
}
