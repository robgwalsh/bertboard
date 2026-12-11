// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import type { ProblemCount } from "../views/editor-model";
import { FileList, kilobytes } from "./FileList";

afterEach(() => {
  cleanup();
});

const PATHS = ["main.s", "lib/sound.s", "nes.cfg"];
const NO_PROBLEMS: ReadonlyMap<string, ProblemCount> = new Map();

/** The list, holding its own selection as the editor does. */
function Harness({
  problems = NO_PROBLEMS,
  running,
}: {
  readonly problems?: ReadonlyMap<string, ProblemCount>;
  readonly running?: string;
}) {
  const [active, setActive] = useState<string | undefined>("main.s");
  return (
    <FileList
      paths={PATHS}
      others={[{ path: "art/tiles.chr", size: 8192 }]}
      active={active}
      problems={problems}
      running={running}
      onSelect={setActive}
    />
  );
}

function selected(): string | null {
  return screen.getByRole("tab", { selected: true }).textContent;
}

describe("FileList", () => {
  it("lists the files down the side, with their folders, and picks one on a click", () => {
    render(<Harness />);
    const list = screen.getByRole("tablist", { name: "Files" });
    expect(list.getAttribute("aria-orientation")).toBe("vertical");
    expect(
      within(list)
        .getAllByRole("tab")
        .map((tab) => tab.textContent),
    ).toEqual(PATHS);
    expect(screen.getByText("lib/").className).toBe("file__folder");
    expect(selected()).toBe("main.s");

    fireEvent.click(screen.getByRole("tab", { name: "nes.cfg" }));
    expect(selected()).toBe("nes.cfg");
    // Only the shown file is in the tab order.
    expect(screen.getAllByRole("tab").map((tab) => tab.tabIndex)).toEqual([-1, -1, 0]);
  });

  it("moves between files with the arrow keys, Home and End, wrapping round", () => {
    render(<Harness />);
    const list = screen.getByRole("tablist");
    fireEvent.keyDown(list, { key: "ArrowDown" });
    expect(selected()).toBe("lib/sound.s");
    expect(document.activeElement?.textContent).toBe("lib/sound.s");
    fireEvent.keyDown(list, { key: "End" });
    expect(selected()).toBe("nes.cfg");
    fireEvent.keyDown(list, { key: "ArrowDown" });
    expect(selected()).toBe("main.s");
    fireEvent.keyDown(list, { key: "ArrowUp" });
    expect(selected()).toBe("nes.cfg");
    fireEvent.keyDown(list, { key: "Home" });
    expect(selected()).toBe("main.s");
    fireEvent.keyDown(list, { key: "a" });
    expect(selected()).toBe("main.s");
  });

  it("counts each file's problems and marks the running line's file", () => {
    render(
      <Harness
        problems={
          new Map([
            ["main.s", { errors: 2, warnings: 1 }],
            ["nes.cfg", { errors: 0, warnings: 1 }],
          ])
        }
        running="lib/sound.s"
      />,
    );
    const main = screen.getByRole("tab", { name: "main.s" });
    expect(main.querySelector(".file__count--error")?.textContent).toBe("3");
    expect(screen.getByRole("tab", { description: "2 errors, 1 warning" })).toBe(main);
    expect(screen.getByRole("tab", { description: "1 warning" }).textContent).toContain("nes.cfg");
    const sound = screen.getByRole("tab", { description: "The running line is here." });
    expect(sound.querySelector(".file__running--here")).not.toBeNull();
    expect(sound.textContent).toBe("lib/sound.s");
  });

  it("lists the files that are not text below, with their sizes", () => {
    render(<Harness />);
    const others = screen.getByRole("list", { name: "Other files, not shown here" });
    expect(within(others).getByRole("listitem").textContent).toBe("art/tiles.chr8.0 KB");
  });
});

describe("kilobytes", () => {
  it("gives small files in bytes and the rest in kilobytes", () => {
    expect(kilobytes(512)).toBe("512 B");
    expect(kilobytes(49_168)).toBe("48.0 KB");
  });
});
