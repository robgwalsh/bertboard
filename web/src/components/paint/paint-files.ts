/**
 * The Board Paint tool's files: telling a reading from a photograph as they
 * are opened, and writing the reading back as a PNG.
 */

import { fromRgba, paletteShare, toRgba, type Picture } from "../../views/paint/picture";

/**
 * A picture file as opened: a reading, if nearly all of it is the palette's
 * colours, with how many of its pixels were not and took the nearest; else
 * a photograph.
 */
export type OpenedPicture =
  | { readonly name: string; readonly picture: Picture; readonly inexact: number }
  | { readonly name: string; readonly photo: ImageBitmap };

/** The least share of a picture's pixels that are the palette's colours for it to be a reading: a soft brush leaves a few that are not. */
const READING_SHARE = 0.9;

/** How many rows of a picture are looked at to tell what it is. */
const SAMPLED_ROWS = 16;

function context(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const made = canvas.getContext("2d", { willReadFrequently: true });
  if (made === null) {
    throw new Error("This browser cannot draw the picture.");
  }
  return made;
}

/** Opens a picture file, with its colours as the file has them; throws if it is not a picture. */
export async function openPicture(file: File): Promise<OpenedPicture> {
  const bitmap = await createImageBitmap(file, {
    colorSpaceConversion: "none",
    premultiplyAlpha: "none",
  });
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const drawing = context(canvas);
  drawing.drawImage(bitmap, 0, 0);
  // Rows spread down the picture say what it is, without reading all of a photograph.
  const rows = Array.from({ length: SAMPLED_ROWS }, (_, each) =>
    Math.floor(((each + 0.5) * bitmap.height) / SAMPLED_ROWS),
  );
  const share =
    rows.reduce(
      (sum, y) => sum + paletteShare(drawing.getImageData(0, y, bitmap.width, 1).data),
      0,
    ) / rows.length;
  if (share < READING_SHARE) {
    return { name: file.name, photo: bitmap };
  }
  const all = drawing.getImageData(0, 0, bitmap.width, bitmap.height);
  bitmap.close();
  return { name: file.name, ...fromRgba(all.data, all.width, all.height) };
}

/** The reading as a PNG, every pixel exactly its colour. */
export async function pngOf(picture: Picture): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = picture.width;
  canvas.height = picture.height;
  const whole = { x: 0, y: 0, width: picture.width, height: picture.height };
  context(canvas).putImageData(
    new ImageData(toRgba(picture, whole), picture.width, picture.height),
    0,
    0,
  );
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob === null) {
        reject(new Error("This browser could not write the picture."));
      } else {
        resolve(blob);
      }
    }, "image/png");
  });
}

/** The browser's save picker, where it has one (Chrome and Edge do). */
interface SavePicker {
  showSaveFilePicker?: (options: {
    suggestedName: string;
    types: { description: string; accept: Record<string, string[]> }[];
  }) => Promise<FileSystemFileHandle>;
}

/** How a save ended: written to the file chosen, downloaded, or called off in the picker. */
export type Saved = "written" | "downloaded" | "cancelled";

/**
 * Where a reading is saved. The first save asks for the file, and later ones
 * write the same file without asking; a browser with no save picker downloads
 * the picture each time.
 */
export class ReadingFile {
  #handle: FileSystemFileHandle | undefined;

  /** Saves `picture`, suggesting `name` when it asks where. */
  async save(picture: Picture, name: string): Promise<Saved> {
    const blob = await pngOf(picture);
    const picker = (window as Window & SavePicker).showSaveFilePicker;
    if (picker === undefined) {
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = name;
      link.click();
      URL.revokeObjectURL(url);
      return "downloaded";
    }
    if (this.#handle === undefined) {
      try {
        this.#handle = await picker.call(window, {
          suggestedName: name,
          types: [{ description: "PNG picture", accept: { "image/png": [".png"] } }],
        });
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          return "cancelled";
        }
        throw error;
      }
    }
    const writable = await this.#handle.createWritable();
    await writable.write(blob);
    await writable.close();
    return "written";
  }
}
