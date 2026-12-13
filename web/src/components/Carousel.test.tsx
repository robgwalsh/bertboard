// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Carousel } from "./Carousel";

/** The strip's widths, which jsdom does not lay out. */
const widths = { clientWidth: 400, scrollWidth: 1000 };
let resized: () => void = () => undefined;

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: () => void) {
        resized = callback;
      }
      observe(): void {
        resized();
      }
      disconnect(): void {
        resized = () => undefined;
      }
    },
  );
  for (const name of ["clientWidth", "scrollWidth"] as const) {
    vi.spyOn(Element.prototype, name, "get").mockImplementation(() => widths[name]);
  }
  Element.prototype.scrollBy = function scrollBy(
    this: Element,
    options?: ScrollToOptions | number,
  ) {
    const left = typeof options === "object" ? (options.left ?? 0) : 0;
    this.scrollLeft = Math.min(this.scrollLeft + left, widths.scrollWidth - widths.clientWidth);
    fireEvent.scroll(this);
  };
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  widths.scrollWidth = 1000;
});

const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
const press = (name: string) => {
  act(() => {
    button(name).click();
  });
};

describe("Carousel", () => {
  it("moves through its cards, its arrows stopping at the ends", () => {
    render(
      <Carousel title="Games">
        <li>One</li>
      </Carousel>,
    );
    const strip = screen.getByRole("list");
    expect(button("Back through Games").disabled).toBe(true);
    press("On through Games");
    expect(strip.scrollLeft).toBe(320);
    expect(button("Back through Games").disabled).toBe(false);
    press("On through Games");
    expect(strip.scrollLeft).toBe(600);
    expect(button("On through Games").disabled).toBe(true);
    press("Back through Games");
    expect(strip.scrollLeft).toBe(280);
  });

  it("has no arrows while every card fits", () => {
    widths.scrollWidth = 400;
    render(
      <Carousel title="Games">
        <li>One</li>
      </Carousel>,
    );
    expect(screen.queryByRole("button")).toBeNull();
    widths.scrollWidth = 500;
    act(() => {
      resized();
    });
    expect(screen.getAllByRole("button")).toHaveLength(2);
  });
});
