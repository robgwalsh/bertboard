// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeResizeObserver } from "../../test/resize-observer";
import type { Picture } from "../../views/paint/picture";
import { BoardPaint } from "./BoardPaint";
import { openPicture, type OpenedPicture, type Saved } from "./paint-files";

const save = vi.fn<(picture: Picture, name: string) => Promise<Saved>>();

vi.mock("./paint-files", () => ({
  openPicture: vi.fn(),
  ReadingFile: class {
    save = save;
  },
}));

/** A reading of bare board, 8 by 4, its left column not traced. */
function reading(): Picture {
  const pixels = new Uint8Array(32).fill(1);
  for (let y = 0; y < 4; y += 1) {
    pixels[y * 8] = 0;
  }
  return { width: 8, height: 4, pixels };
}

/** jsdom has no canvas, dialogs without their methods, and no layout: the canvas is 800 by 400, so the reading fits at 100 pixels to one. */
beforeAll(() => {
  const drawing = new Proxy(
    {},
    {
      get: () => () => undefined,
      set: () => true,
    },
  );
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    drawing as CanvasRenderingContext2D,
  );
  vi.stubGlobal("ResizeObserver", FakeResizeObserver);
  vi.stubGlobal(
    "ImageData",
    class {
      constructor(
        readonly data: Uint8ClampedArray,
        readonly width: number,
        readonly height: number,
      ) {}
    },
  );
  Object.defineProperties(HTMLElement.prototype, {
    clientWidth: { configurable: true, get: () => 800 },
    clientHeight: { configurable: true, get: () => 400 },
  });
  HTMLElement.prototype.setPointerCapture = () => undefined;
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute("open");
  };
});

beforeEach(() => {
  save.mockReset();
  save.mockResolvedValue("written");
  vi.mocked(openPicture).mockReset();
  localStorage.clear();
});

afterEach(cleanup);

const pressed = (name: string) =>
  screen.getByRole("button", { name }).getAttribute("aria-pressed") === "true";

/** Opens files through the hidden input, as the picker does, each read as `opened` says. */
async function openFiles(...opened: OpenedPicture[]): Promise<void> {
  for (const each of opened) {
    vi.mocked(openPicture).mockResolvedValueOnce(each);
  }
  const files = opened.map((each) => new File([], each.name, { type: "image/png" }));
  await act(async () => {
    fireEvent.change(screen.getByLabelText("Open pictures"), { target: { files } });
    await Promise.resolve();
  });
}

/** Opens a reading and returns it, to watch what is painted on it. */
async function openReading(): Promise<Picture> {
  const picture = reading();
  await openFiles({ name: "reading.png", picture, inexact: 0 });
  await waitFor(() => screen.getByLabelText("The reading, to paint on"));
  return picture;
}

/** A pointer event on the canvas at a pixel of the 8 by 4 reading's middle. */
function pointer(type: string, x: number, y: number, init: MouseEventInit = {}): void {
  const canvas = screen.getByLabelText("The reading, to paint on");
  act(() => {
    canvas.dispatchEvent(
      new MouseEvent(type, {
        bubbles: true,
        button: 0,
        clientX: x * 100 + 50,
        clientY: y * 100 + 50,
        ...init,
      }),
    );
  });
}

function rows(picture: Picture): string[] {
  const text = Array.from(picture.pixels, String).join("");
  return Array.from({ length: picture.height }, (_, y) =>
    text.slice(y * picture.width, (y + 1) * picture.width),
  );
}

describe("Board Paint", () => {
  it("opens as a modal dialog that says how to start, with nothing to save or undo", () => {
    render(<BoardPaint onClose={() => undefined} />);
    const dialog = screen.getByRole("dialog", { name: "Board Paint" });
    expect(dialog.hasAttribute("open")).toBe(true);
    expect(dialog.hasAttribute("data-own-keys"), "its keys are not the console's").toBe(true);
    expect(dialog.textContent).toContain("sh scripts/paint-board.sh BOARD export");
    for (const name of ["Save", "Undo", "Redo", "Fit"]) {
      expect(screen.getByRole("button", { name }).hasAttribute("disabled"), name).toBe(true);
    }
  });

  it("picks the tool, the colour and the thickness with its keys and its buttons", () => {
    render(<BoardPaint onClose={() => undefined} />);
    const dialog = screen.getByRole("dialog", { name: "Board Paint" });
    expect(pressed("Brush")).toBe(true);
    expect(pressed("Copper")).toBe(true);
    fireEvent.keyDown(dialog, { key: "l" });
    expect(pressed("Line")).toBe(true);
    fireEvent.keyDown(dialog, { key: "F" });
    expect(pressed("Fill")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Brush" }));
    expect(pressed("Brush")).toBe(true);
    fireEvent.keyDown(dialog, { key: "1" });
    expect(pressed("Bare board")).toBe(true);
    fireEvent.keyDown(dialog, { key: "3" });
    expect(pressed("Metal")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Copper" }));
    expect(pressed("Copper")).toBe(true);
    const thickness = screen.getByLabelText<HTMLInputElement>("Thickness");
    expect(thickness.value).toBe("3");
    fireEvent.keyDown(dialog, { key: "]" });
    fireEvent.keyDown(dialog, { key: "]" });
    expect(thickness.value).toBe("5");
    fireEvent.keyDown(dialog, { key: "[" });
    expect(thickness.value).toBe("4");
    fireEvent.change(thickness, { target: { value: "900" } });
    expect(thickness.value, "no thicker than the tools allow").toBe("64");
    fireEvent.keyDown(thickness, { key: "1" });
    expect(pressed("Copper"), "a digit typed into the thickness is not a colour").toBe(true);
  });

  it("remembers how much of the photograph shows", async () => {
    const { unmount } = render(<BoardPaint onClose={() => undefined} />);
    const fader = () => screen.getByLabelText<HTMLInputElement>(/^Photograph/);
    expect(fader().value).toBe("50");
    expect(fader().disabled, "no photograph yet").toBe(true);
    await openFiles(
      { name: "reading.png", picture: reading(), inexact: 0 },
      { name: "photo.png", photo: { width: 8, height: 4 } as ImageBitmap },
    );
    expect(fader().disabled).toBe(false);
    fireEvent.change(fader(), { target: { value: "20" } });
    unmount();
    render(<BoardPaint onClose={() => undefined} />);
    expect(fader().value).toBe("20");
  });

  it("refuses a photograph that is not the reading's size, and says how many pixels were blended", async () => {
    render(<BoardPaint onClose={() => undefined} />);
    await openFiles(
      { name: "reading.png", picture: reading(), inexact: 0 },
      { name: "photo.png", photo: { width: 9, height: 4 } as ImageBitmap },
    );
    expect(screen.getByRole("status").textContent).toContain(
      "The photograph is 9×4 and the reading 8×4",
    );
    expect(screen.queryByLabelText("The reading, to paint on")).toBeNull();
    await openFiles({ name: "reading.png", picture: reading(), inexact: 2116 });
    expect(screen.getByRole("status").textContent).toContain("2,116 pixels of reading.png");
  });

  it("paints with the brush, a snapped line and a fill, and undoes and redoes each", async () => {
    render(<BoardPaint onClose={() => undefined} />);
    const dialog = screen.getByRole("dialog", { name: "Board Paint" });
    const picture = await openReading();
    fireEvent.change(screen.getByLabelText("Thickness"), { target: { value: "1" } });

    pointer("pointerdown", 1, 0);
    pointer("pointermove", 3, 0);
    pointer("pointerup", 3, 0);
    expect(rows(picture)).toEqual(["02221111", "01111111", "01111111", "01111111"]);
    expect(dialog.textContent).toContain("reading.png (not saved)");

    fireEvent.keyDown(dialog, { key: "l" });
    fireEvent.keyDown(dialog, { key: "3" });
    pointer("pointerdown", 2, 2);
    pointer("pointermove", 6, 3);
    pointer("pointermove", 7, 3);
    pointer("pointerup", 7, 3);
    expect(rows(picture)[2], "the line ran level, not to the pointer's row").toBe("01333333");
    expect(rows(picture)[3]).toBe("01111111");

    fireEvent.keyDown(dialog, { key: "f" });
    fireEvent.keyDown(dialog, { key: "2" });
    pointer("pointerdown", 4, 3);
    expect(rows(picture), "all the bare board that joins up, and no black").toEqual([
      "02222222",
      "02222222",
      "02333333",
      "02222222",
    ]);

    fireEvent.keyDown(dialog, { key: "z", ctrlKey: true });
    expect(rows(picture)[3]).toBe("01111111");
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(rows(picture)[2]).toBe("01111111");
    fireEvent.keyDown(dialog, { key: "y", ctrlKey: true });
    expect(rows(picture)[2]).toBe("01333333");
    fireEvent.keyDown(dialog, { key: "Z", ctrlKey: true, shiftKey: true });
    expect(rows(picture)[3]).toBe("02222222");
    expect(screen.getByRole("button", { name: "Redo" }).hasAttribute("disabled")).toBe(true);
  });

  it("draws a line at any angle while Shift is held, and picks a colour with Alt", async () => {
    render(<BoardPaint onClose={() => undefined} />);
    const dialog = screen.getByRole("dialog", { name: "Board Paint" });
    const picture = await openReading();
    fireEvent.change(screen.getByLabelText("Thickness"), { target: { value: "1" } });
    fireEvent.keyDown(dialog, { key: "l" });
    pointer("pointerdown", 1, 0);
    pointer("pointermove", 7, 2, { shiftKey: true });
    pointer("pointerup", 7, 2, { shiftKey: true });
    expect(rows(picture)).toEqual(["02211111", "01122211", "01111122", "01111111"]);
    fireEvent.keyDown(dialog, { key: "3" });
    pointer("pointerdown", 1, 0, { altKey: true });
    expect(pressed("Copper"), "picked from the picture").toBe(true);
    pointer("pointerdown", 0, 0, { altKey: true });
    expect(pressed("Copper"), "black is not a colour to paint with").toBe(true);
  });

  it("saves the reading, and then has nothing unsaved", async () => {
    render(<BoardPaint onClose={() => undefined} />);
    const dialog = screen.getByRole("dialog", { name: "Board Paint" });
    const picture = await openReading();
    pointer("pointerdown", 4, 2);
    pointer("pointerup", 4, 2);
    await act(async () => {
      fireEvent.keyDown(dialog, { key: "s", ctrlKey: true });
      await Promise.resolve();
    });
    expect(save).toHaveBeenCalledWith(picture, "reading.png");
    await waitFor(() => {
      expect(dialog.textContent).not.toContain("(not saved)");
    });
    expect(screen.getByRole("status").textContent).toContain("Saved reading.png");
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(dialog.textContent, "an undo after saving is unsaved too").toContain("(not saved)");
  });

  it("asks before closing with paint not saved, and closes at once with none", async () => {
    const onClose = vi.fn();
    render(<BoardPaint onClose={onClose} />);
    const dialog = screen.getByRole("dialog", { name: "Board Paint" });
    await openReading();
    pointer("pointerdown", 4, 2);
    pointer("pointerup", 4, 2);
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
    const question = screen.getByRole("dialog", { name: "Close without saving?" });
    expect(question.hasAttribute("open")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Keep painting" }));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Close Board Paint" }));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalled();

    cleanup();
    onClose.mockClear();
    render(<BoardPaint onClose={onClose} />);
    fireEvent.click(screen.getByRole("button", { name: "Close Board Paint" }));
    expect(onClose).toHaveBeenCalled();
  });
});
