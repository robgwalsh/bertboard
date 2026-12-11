// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { BOARD_ENTRIES } from "../../boards/catalogue";
import type { SupportedBoard } from "../../emulator";
import { STUDIES, TRICKS } from "../../tricks/catalogue";
import { BoardLibrary } from "./BoardLibrary";

afterEach(cleanup);

const NONE: readonly SupportedBoard[] = [];

/** The library, with the page it has open held as `App` holds it. */
function Library({ supported = NONE }: { readonly supported?: readonly SupportedBoard[] }) {
  const [entry, setEntry] = useState<string>();
  return <BoardLibrary supported={supported} running={undefined} entry={entry} onOpen={setEntry} />;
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
    render(<Library />);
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

  it("lights the parts behind a slice of the map, and the slices a part is behind", () => {
    render(<Library />);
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
    render(<Library supported={[{ mapper: 66, board: "GxROM", bankingChip: "74HC161" }]} />);
    fireEvent.click(screen.getByRole("checkbox", { name: "Only the boards emulated here" }));
    expect(screen.getAllByRole("heading", { level: 4 }).map((name) => name.textContent)).toEqual([
      "GxROM",
    ]);
    expect(screen.getByText("1 of " + String(BOARD_ENTRIES.length) + " boards")).toBeDefined();
  });

  it("keeps the tricks on a shelf of their own", () => {
    render(<Library />);
    expect(screen.getByRole("searchbox", { name: "Search the boards" })).toBeDefined();
    expect(screen.queryByRole("heading", { name: "Case studies" })).toBeNull();

    fireEvent.click(screen.getByRole("tab", { name: "Tricks" }));
    expect(screen.getByRole("tab", { name: "Tricks" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.queryByRole("searchbox")).toBeNull();
    for (const trick of TRICKS) {
      expect(screen.getByRole("heading", { name: trick.title })).toBeDefined();
    }
  });

  it("opens a case study, and comes back to the tricks", () => {
    const [study] = STUDIES;
    if (study === undefined) {
      throw new Error("no case study");
    }
    render(<Library />);
    fireEvent.click(screen.getByRole("tab", { name: "Tricks" }));
    fireEvent.click(screen.getByRole("button", { name: new RegExp(study.title) }));
    expect(screen.getByRole("heading", { level: 2, name: study.title })).toBeDefined();
    for (const section of study.sections) {
      expect(screen.getByRole("heading", { name: section.title })).toBeDefined();
    }

    fireEvent.click(screen.getByRole("button", { name: "Tricks" }));
    expect(screen.getByRole("heading", { name: "Case studies" })).toBeDefined();
  });
});
