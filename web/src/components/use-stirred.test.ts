// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { STILL_MS, useStirred } from "./use-stirred";

describe("useStirred", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("is stirred until the pointer has been still for STILL_MS", () => {
    const { result } = renderHook(() => useStirred());
    expect(result.current.stirred).toBe(false);

    act(() => {
      result.current.stir();
    });
    expect(result.current.stirred).toBe(true);
    act(() => {
      vi.advanceTimersByTime(STILL_MS - 1);
      result.current.stir();
    });
    act(() => {
      vi.advanceTimersByTime(STILL_MS - 1);
    });
    expect(result.current.stirred, "each move starts the wait again").toBe(true);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current.stirred).toBe(false);
  });

  it("settles at once when the pointer leaves", () => {
    const { result } = renderHook(() => useStirred());
    act(() => {
      result.current.stir();
    });
    act(() => {
      result.current.settle();
    });
    expect(result.current.stirred).toBe(false);
    act(() => {
      vi.advanceTimersByTime(STILL_MS);
    });
    expect(result.current.stirred).toBe(false);
  });
});
