// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { BuiltinGame } from "../games/catalogue";
import { Library } from "../library/store";
import { FakeRunner, MemoryLibraryStore } from "../test/library";
import { MemoryStateStore } from "../test/platform";
import { CoolGames } from "./CoolGames";
import { LibraryContext } from "./library-context";

beforeAll(() => {
  // jsdom lays nothing out, so there is nothing to observe.
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe = () => undefined;
      disconnect = () => undefined;
    },
  );
});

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

/** A library, and the paths of what it opens. */
async function setUp() {
  const runner = new FakeRunner();
  const library = new Library({
    store: new MemoryLibraryStore(),
    states: new MemoryStateStore(),
    runner,
    load: () => Promise.resolve(new Uint8Array(1)),
  });
  await library.load();
  return { library, opened: runner.opened };
}

describe("CoolGames", () => {
  it("shows the games made here, and plays one", async () => {
    const { library, opened } = await setUp();
    let played = 0;
    render(
      <LibraryContext value={library}>
        <CoolGames
          games={[GAME]}
          action="Play"
          onChoose={() => {
            played += 1;
          }}
        />
      </LibraryContext>,
    );
    expect(screen.getByRole("heading", { name: "Cool Games" })).toBeDefined();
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
