import { describe, expect, it } from "vitest";
import { Change, History } from "./history";
import type { Picture } from "./picture";
import { stamp } from "./strokes";

function board(width: number, height: number): Picture {
  return { width, height, pixels: new Uint8Array(width * height).fill(1) };
}

/** Paints one pixel in `colour` and keeps it as a step. */
function paint(picture: Picture, history: History, x: number, colour: number): void {
  const change = new Change(colour);
  history.push(change, stamp(picture, change, { x, y: 0 }, 1));
}

describe("the paint's history", () => {
  it("takes steps back and paints them again, saying where", () => {
    const picture = board(4, 1);
    const history = new History();
    paint(picture, history, 0, 2);
    paint(picture, history, 3, 3);
    expect([...picture.pixels]).toEqual([2, 1, 1, 3]);
    expect(history.undo(picture)).toEqual({ x: 3, y: 0, width: 1, height: 1 });
    expect([...picture.pixels]).toEqual([2, 1, 1, 1]);
    expect(history.undo(picture)).toEqual({ x: 0, y: 0, width: 1, height: 1 });
    expect(history.undo(picture)).toBeUndefined();
    expect(history.canUndo).toBe(false);
    expect(history.redo(picture)).toEqual({ x: 0, y: 0, width: 1, height: 1 });
    history.redo(picture);
    expect([...picture.pixels]).toEqual([2, 1, 1, 3]);
    expect(history.canRedo).toBe(false);
  });

  it("forgets what was undone once something new is painted", () => {
    const picture = board(4, 1);
    const history = new History();
    paint(picture, history, 0, 2);
    history.undo(picture);
    paint(picture, history, 1, 3);
    expect(history.canRedo).toBe(false);
    expect([...picture.pixels]).toEqual([1, 3, 1, 1]);
  });

  it("does not keep a change that changed nothing", () => {
    const picture = board(4, 1);
    const history = new History();
    paint(picture, history, 0, 1);
    expect(history.canUndo).toBe(false);
  });

  it("names the step the picture is at, so a save can tell whether it is the newest", () => {
    const picture = board(4, 1);
    const history = new History();
    expect(history.at).toBe(0);
    paint(picture, history, 0, 2);
    const saved = history.at;
    paint(picture, history, 1, 2);
    expect(history.at).not.toBe(saved);
    history.undo(picture);
    expect(history.at).toBe(saved);
    history.undo(picture);
    expect(history.at).toBe(0);
    paint(picture, history, 2, 3);
    expect(history.at, "a new step is never an old one's").not.toBe(saved);
  });

  it("forgets its oldest steps past its limit, keeping the newest", () => {
    const picture = board(4, 1);
    const history = new History(12);
    paint(picture, history, 0, 2);
    paint(picture, history, 1, 2);
    paint(picture, history, 2, 2);
    expect(history.undo(picture)).toBeDefined();
    expect(history.undo(picture)).toBeDefined();
    expect(history.undo(picture), "the first step was dropped").toBeUndefined();
    expect([...picture.pixels]).toEqual([2, 1, 1, 1]);
  });

  it("grows to hold a large change", () => {
    const picture = board(40, 40);
    const change = new Change(2);
    stamp(picture, change, { x: 20, y: 20 }, 40);
    expect(change.length).toBe(1600);
    change.revert(picture);
    expect(picture.pixels.every((pixel) => pixel === 1)).toBe(true);
    change.apply(picture);
    expect(picture.pixels.every((pixel) => pixel === 2)).toBe(true);
  });
});
