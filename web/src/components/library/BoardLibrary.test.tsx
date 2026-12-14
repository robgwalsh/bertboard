// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { BOARD_ENTRIES } from "../../boards/catalogue";
import type { SupportedBoard } from "../../emulator";
import { BoardLibrary } from "./BoardLibrary";

afterEach(cleanup);

/** Renders the library, nothing running. */
function renderLibrary(supported: readonly SupportedBoard[] = []): void {
  render(<BoardLibrary supported={supported} running={undefined} entry={undefined} />);
}

/** The row for the board called `name`. */
function row(name: string): HTMLElement {
  const found = screen.getByRole("heading", { level: 4, name }).closest("li");
  if (found === null) {
    throw new Error(`no row for ${name}`);
  }
  return found;
}

/** The labels of the parts lit on `board`'s drawing. */
function litParts(board: HTMLElement): (string | null)[] {
  return [...board.querySelectorAll(".pcb__chip--lit")].map((chip) =>
    chip.getAttribute("aria-label"),
  );
}

describe("BoardLibrary", () => {
  it("lists every board, a row each, each a link to its page on the NESdev wiki", () => {
    renderLibrary();
    const links = screen
      .getAllByRole("listitem")
      .filter((item) => item.classList.contains("board-row"))
      .map((item) => within(item).getByRole("link"));
    expect(links.map((link) => link.getAttribute("href"))).toEqual(
      expect.arrayContaining(BOARD_ENTRIES.map((entry) => entry.wiki)),
    );
    expect(links).toHaveLength(BOARD_ENTRIES.length);
    for (const link of links) {
      expect(link.getAttribute("target")).toBe("_blank");
    }
  });

  it("explains every look a slice of a memory map can have", () => {
    renderLibrary();
    const legend = screen.getByRole("region", { name: "How to read the memory maps" });
    const looks = (root: ParentNode) =>
      new Set(
        [...root.querySelectorAll(".memory-map__window")].flatMap((slice) =>
          [...slice.classList].filter((name) => name.startsWith("memory-map__window--")),
        ),
      );
    expect(looks(legend)).toEqual(looks(document));
    expect(
      within(legend)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toContain("ROM, switchable");
  });

  it("lights the parts behind a slice of the map, and the slices a part is behind", () => {
    renderLibrary();
    const uxrom = row("UxROM");
    const switched = within(uxrom).getByTitle("$8000–$BFFF: 16 KiB bank");
    fireEvent.pointerEnter(switched);
    expect(litParts(uxrom)).toEqual([
      "PRG ROM, 64–128 KiB (UNROM), 256 KiB (UOROM)",
      "74HC161",
      "74HC32",
    ]);
    fireEvent.pointerLeave(switched);
    expect(litParts(uxrom)).toEqual([]);

    const latch = within(uxrom).getByLabelText("74HC161");
    fireEvent.pointerEnter(latch);
    expect(
      [...uxrom.querySelectorAll(".memory-map__window--lit")].map((slice) =>
        slice.getAttribute("title"),
      ),
      "the latch switches only the first half of the program",
    ).toEqual(["$8000–$BFFF: 16 KiB bank"]);
    expect(screen.getByRole("tooltip").textContent).toContain("74HC161");
  });

  it("keeps only the boards emulated here when asked", () => {
    renderLibrary([{ mapper: 66, board: "GxROM", bankingChip: "74HC161" }]);
    fireEvent.click(screen.getByRole("checkbox", { name: "Only the boards emulated here" }));
    expect(screen.getAllByRole("heading", { level: 4 }).map((name) => name.textContent)).toEqual([
      "GxROM",
    ]);
    expect(screen.getByText("1 of " + String(BOARD_ENTRIES.length) + " boards")).toBeDefined();
  });
});
