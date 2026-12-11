import { describe, expect, it } from "vitest";
import { SPLIT, clampShare, parseShare, shareAfterKey, shareAt, shareText } from "./chip-split";

describe("clampShare", () => {
  it("keeps the die between its least and greatest share", () => {
    expect(clampShare(0)).toBe(SPLIT.min);
    expect(clampShare(0.5)).toBe(0.5);
    expect(clampShare(1)).toBe(SPLIT.max);
  });
});

describe("parseShare", () => {
  it("reads back what shareText wrote", () => {
    expect(parseShare(shareText(0.4))).toBeCloseTo(0.4);
  });

  it("starts at the initial share when nothing, or nonsense, was kept", () => {
    expect(parseShare(null)).toBe(SPLIT.initial);
    expect(parseShare("wide")).toBe(SPLIT.initial);
    expect(parseShare("Infinity")).toBe(SPLIT.initial);
  });

  it("clamps a share kept from outside the range", () => {
    expect(parseShare("0.05")).toBe(SPLIT.min);
  });
});

describe("shareAt", () => {
  it("puts the line under the pointer", () => {
    expect(shareAt(600, 100, 1000)).toBeCloseTo(0.5);
  });

  it("stops at either end", () => {
    expect(shareAt(100, 100, 1000)).toBe(SPLIT.min);
    expect(shareAt(1200, 100, 1000)).toBe(SPLIT.max);
  });

  it("starts at the initial share in a split with no width", () => {
    expect(shareAt(50, 0, 0)).toBe(SPLIT.initial);
  });
});

describe("shareAfterKey", () => {
  it("moves the line a step with the arrows", () => {
    expect(shareAfterKey("ArrowLeft", 0.5)).toBeCloseTo(0.5 - SPLIT.step);
    expect(shareAfterKey("ArrowRight", 0.5)).toBeCloseTo(0.5 + SPLIT.step);
    expect(shareAfterKey("ArrowRight", SPLIT.max)).toBe(SPLIT.max);
  });

  it("moves it to either end with Home and End", () => {
    expect(shareAfterKey("Home", 0.5)).toBe(SPLIT.min);
    expect(shareAfterKey("End", 0.5)).toBe(SPLIT.max);
  });

  it("ignores other keys", () => {
    expect(shareAfterKey("ArrowUp", 0.5)).toBeUndefined();
  });
});
