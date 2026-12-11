// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { OpenedFile } from "../files";
import type { BuiltinGame } from "../games/catalogue";
import { Library } from "../library/store";
import { MemoryLibraryStore } from "../test/library";
import { CoolGames } from "./CoolGames";
import { LibraryContext } from "./library-context";

afterEach(() => {
  cleanup();
});

const GAME: BuiltinGame = {
  id: "shooter",
  title: "Shooter",
  description: "Shoot everything.",
  controls: "A fires.",
  screenshot: "/shooter.png",
  files: [{ path: "shooter/main.s", url: "/main.s" }],
};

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

describe("CoolGames", () => {
  it("shows the games made here, and plays one", async () => {
    const { library, opened } = await setUp();
    let played = 0;
    render(
      <LibraryContext value={library}>
        <CoolGames
          games={[GAME]}
          onPlay={() => {
            played += 1;
          }}
        />
      </LibraryContext>,
    );
    expect(screen.getByRole("heading", { level: 2, name: "Cool Games" })).toBeDefined();
    expect(screen.getByRole("heading", { name: "Shooter" })).toBeDefined();
    expect(screen.getByText("Shoot everything.")).toBeDefined();
    act(() => {
      screen.getByRole("button", { name: "Play Shooter" }).click();
    });
    await waitFor(() => {
      expect(opened).toEqual([["shooter/main.s"]]);
    });
    expect(played, "the page hears that a game is being played").toBe(1);
  });
});
