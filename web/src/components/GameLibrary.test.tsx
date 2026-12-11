// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { OpenedFile } from "../files";
import { Library } from "../library/store";
import { MemoryLibraryStore } from "../test/library";
import { GameLibrary } from "./GameLibrary";
import { LibraryContext } from "./library-context";

afterEach(() => {
  cleanup();
});

/** A file as an `<input type="file">` gives it: jsdom leaves out its folder path, which a browser sets to "" for a picked file. */
function file(path: string, contents: string): File {
  const picked = new File([contents], path.slice(path.lastIndexOf("/") + 1));
  Object.defineProperty(picked, "webkitRelativePath", { value: "" });
  return picked;
}

/** A library whose opener records the paths it is given. */
async function setUp() {
  const opened: string[][] = [];
  const library = new Library(
    new MemoryLibraryStore(),
    (files: readonly OpenedFile[]) => {
      opened.push(files.map((each) => each.path));
      return Promise.resolve();
    },
    () => Promise.resolve(new Uint8Array(1)),
  );
  await library.load();
  return { library, opened };
}

describe("GameLibrary", () => {
  it("adds ROMs to the library, opens them and removes them", async () => {
    const { library, opened } = await setUp();
    const closed: string[] = [];
    render(
      <LibraryContext value={library}>
        <GameLibrary
          onOpened={() => {
            closed.push("opened");
          }}
        />
      </LibraryContext>,
    );
    expect(screen.getByText(/They are copied into this browser/)).toBeDefined();

    fireEvent.change(screen.getByLabelText("ROMs to add"), {
      target: { files: [file("game.nes", "NES\u001a"), file("notes.txt", "")] },
    });
    expect(await screen.findByText("game")).toBeDefined();
    expect(screen.getByText("ROM")).toBeDefined();

    act(() => {
      screen.getByRole("button", { name: "Open game" }).click();
    });
    await waitFor(() => {
      expect(opened).toEqual([["game.nes"]]);
    });
    expect(closed, "the menu holding the library hears that a game opened").toEqual(["opened"]);

    act(() => {
      screen.getByRole("button", { name: "Remove game" }).click();
    });
    await screen.findByText(/They are copied into this browser/);
  });

  it("narrows the list to the games whose names contain what is typed", async () => {
    const { library } = await setUp();
    render(
      <LibraryContext value={library}>
        <GameLibrary />
      </LibraryContext>,
    );
    expect(screen.queryByRole("searchbox"), "no search box for an empty library").toBeNull();
    fireEvent.change(screen.getByLabelText("ROMs to add"), {
      target: {
        files: [file("Mega Blast.nes", "NES\u001a1"), file("Gorlorn.nes", "NES\u001a2")],
      },
    });
    await screen.findByText("Gorlorn");
    const search = screen.getByRole("searchbox", { name: "Search the library" });

    fireEvent.change(search, { target: { value: "BLAST" } });
    expect(screen.getByText("Mega Blast")).toBeDefined();
    expect(screen.queryByText("Gorlorn")).toBeNull();

    fireEvent.change(search, { target: { value: "zelda" } });
    expect(screen.getByText("No games match “zelda”.")).toBeDefined();

    fireEvent.change(search, { target: { value: "" } });
    expect(screen.getByText("Mega Blast")).toBeDefined();
    expect(screen.getByText("Gorlorn")).toBeDefined();
  });

  it("says when nothing could be added", async () => {
    const { library } = await setUp();
    render(
      <LibraryContext value={library}>
        <GameLibrary />
      </LibraryContext>,
    );
    fireEvent.change(screen.getByLabelText("ROMs to add"), {
      target: { files: [file("notes.txt", "")] },
    });
    expect((await screen.findByRole("status")).textContent).toMatch(/^Nothing to add/);
  });
});
