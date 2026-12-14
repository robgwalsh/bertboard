// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { EmulatorModule } from "../emulator";
import type { BuiltinGame } from "../games/catalogue";
import { Library } from "../library/store";
import { romKey } from "../saves";
import { Session } from "../session";
import { STATE_PICTURE_HEIGHT, STATE_PICTURE_WIDTH } from "../states";
import { FakeRunner, MemoryLibraryStore } from "../test/library";
import { FakePlatform, MemoryStateStore } from "../test/platform";
import { loadTestModule } from "../test/wasm";
import { GameLibrary } from "./GameLibrary";
import { LibraryContext } from "./library-context";
import { SessionContext } from "./session-context";

let wasm: EmulatorModule;

beforeAll(async () => {
  wasm = await loadTestModule();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const HOUR = 3_600_000;

/** A file as an `<input type="file">` gives it: jsdom leaves out its folder path, which a browser sets to "" for a picked file. */
function file(path: string, contents: string): File {
  const picked = new File([contents], path.slice(path.lastIndexOf("/") + 1));
  Object.defineProperty(picked, "webkitRelativePath", { value: "" });
  return picked;
}

const MADE: BuiltinGame = {
  id: "shooter",
  title: "Shooter",
  description: "Shoot everything.",
  screenshot: "/shooter.png",
  files: [{ path: "shooter/main.s", url: "/main.s" }],
};

/** The library drawn, with `roms` added to it: each a name, whose contents are its name too. */
async function setUp(...roms: readonly string[]) {
  return setUpWith([], ...roms);
}

/** As `setUp`, with the games `made` here in the library too. */
async function setUpWith(made: readonly BuiltinGame[], ...roms: readonly string[]) {
  const runner = new FakeRunner();
  const states = new MemoryStateStore();
  const library = new Library({
    games: made,
    store: new MemoryLibraryStore(),
    states,
    runner,
    load: () => Promise.resolve(new Uint8Array(1)),
  });
  await library.load();
  const session = new Session(wasm, new FakePlatform());
  const onPlay = vi.fn();
  const onOpenRom = vi.fn();
  render(
    <SessionContext value={session}>
      <LibraryContext value={library}>
        <GameLibrary onPlay={onPlay} onOpenRom={onOpenRom} />
      </LibraryContext>
    </SessionContext>,
  );
  if (roms.length > 0) {
    add(...roms.map((name) => file(`${name}.nes`, name)));
    await screen.findByRole("button", { name: `Play ${roms[0] ?? ""}` });
  }
  return { library, runner, states, onPlay, onOpenRom, opened: runner.opened };
}

function add(...files: readonly File[]): void {
  fireEvent.change(screen.getByLabelText("ROMs to add"), { target: { files } });
}

/** The names of the games listed, in order. */
function names(): string[] {
  return screen
    .getAllByRole("button", { name: /^Play [^ ]+$/ })
    .map((row) => row.getAttribute("aria-label")?.slice("Play ".length) ?? "");
}

/** The SHA-256 of the ROM `setUp` adds as `name`. */
const keyOf = (name: string) => romKey(new TextEncoder().encode(name));

describe("GameLibrary", () => {
  it("adds ROMs to the library, plays them and removes them", async () => {
    const { opened, onPlay } = await setUp();
    expect(screen.getByText(/They are copied into this browser/)).toBeDefined();
    add(file("game.nes", "NES\u001a"), file("notes.txt", ""));
    const row = await screen.findByRole("button", { name: "Play game" });
    expect(row.textContent).toContain("ROM · ");
    expect(row.textContent).toContain("Not played yet");

    act(() => {
      row.click();
    });
    expect(
      onPlay,
      "the dialog holding the library hears that a game was chosen",
    ).toHaveBeenCalledOnce();
    await waitFor(() => {
      expect(opened).toEqual([["game.nes"]]);
    });

    act(() => {
      screen.getByRole("button", { name: "Remove game" }).click();
    });
    await screen.findByText(/They are copied into this browser/);
  });

  it("narrows the list to the games whose names contain what is typed", async () => {
    await setUp("Blaster", "Gorlorn");
    const search = screen.getByRole("searchbox", { name: "Search the library" });

    fireEvent.change(search, { target: { value: "BLAST" } });
    expect(names()).toEqual(["Blaster"]);

    fireEvent.change(search, { target: { value: "zelda" } });
    expect(screen.getByText("No games match “zelda”.")).toBeDefined();

    fireEvent.change(search, { target: { value: "" } });
    expect(names()).toEqual(["Blaster", "Gorlorn"]);
  });

  it("puts the last played first, or goes by name, and remembers which", async () => {
    const { library, runner } = await setUp("alpha", "beta", "gamma");
    expect(names(), "none played, so by name").toEqual(["alpha", "beta", "gamma"]);
    runner.starts = await keyOf("beta");
    await act(() => library.open(runner.starts ?? ""));
    expect(names()).toEqual(["beta", "alpha", "gamma"]);
    expect(screen.getByRole("button", { name: "Play beta" }).textContent).toContain(
      "Played just now",
    );

    act(() => {
      screen.getByRole("button", { name: "Name" }).click();
    });
    expect(names()).toEqual(["alpha", "beta", "gamma"]);
    expect(localStorage.getItem("nes.libraryRecentFirst")).toBe("off");
  });

  it("shows a game's saved states, newest first, and plays from one", async () => {
    const { library, runner, states } = await setUp("alpha", "beta");
    expect(screen.queryByRole("list", { name: /saved states/ })).toBeNull();
    const key = await keyOf("beta");
    for (const [frame, hoursAgo] of [
      [100, 5],
      [4650, 3],
    ] as const) {
      states.now = Date.now() - (hoursAgo + 0.5) * HOUR;
      await states.save(key, {
        romName: "beta.nes",
        state: new Uint8Array(1),
        frame,
        picture: new Uint8ClampedArray(STATE_PICTURE_WIDTH * STATE_PICTURE_HEIGHT * 4),
      });
    }
    await act(() => library.refresh());
    const shown = within(screen.getByRole("list", { name: "beta’s saved states, newest first" }));
    expect(shown.getAllByRole("button").map((each) => each.getAttribute("aria-label"))).toEqual([
      `Play beta from the state saved 3 h ago, at frame ${(4650).toLocaleString()}`,
      "Play beta from the state saved 5 h ago, at frame 100",
    ]);
    expect(
      screen.getByRole("button", { name: "Play beta" }).textContent,
      "it was played when its newest state was saved",
    ).toContain("Played 3 h ago");

    runner.starts = key;
    act(() => {
      shown.getByRole("button", { name: /5 h ago/ }).click();
    });
    await waitFor(() => {
      expect(runner.loaded).toEqual([0]);
    });
  });

  it("lists a game made here by its screenshot and description, and plays it", async () => {
    const { library, runner, onPlay, opened } = await setUpWith([MADE], "alpha", "zeta");
    expect(names()).toEqual(["alpha", "Shooter", "zeta"]);
    const row = screen.getByRole("button", { name: "Play Shooter" });
    expect(row.querySelector("img")?.getAttribute("src")).toBe("/shooter.png");
    expect(row.textContent).toContain("Shoot everything.");
    expect(screen.queryByRole("button", { name: "Remove Shooter" })).toBeNull();

    runner.starts = "built";
    act(() => {
      row.click();
    });
    expect(onPlay, "as one made here").toHaveBeenCalledExactlyOnceWith(true);
    await waitFor(() => {
      expect(library.getState().plays.has("shooter")).toBe(true);
    });
    expect(opened).toEqual([["shooter/main.s"]]);
    expect(names(), "the last played first").toEqual(["Shooter", "alpha", "zeta"]);
  });

  it("has Open ROM… first, whatever the search", async () => {
    const { onOpenRom } = await setUp("alpha");
    const first = () => screen.getAllByRole("listitem")[0] ?? document.body;
    const openRom = () => within(first()).getByRole("button", { name: "Open ROM…" });
    act(() => {
      openRom().click();
    });
    expect(onOpenRom).toHaveBeenCalledOnce();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "zelda" } });
    expect(openRom()).toBeDefined();
  });

  it("says how to add games while it has only those made here", async () => {
    await setUpWith([MADE]);
    expect(screen.getByText(/They are copied into this browser/)).toBeDefined();
    expect(names()).toEqual(["Shooter"]);
  });

  it("says when nothing could be added", async () => {
    await setUp();
    add(file("notes.txt", ""));
    expect((await screen.findByRole("status")).textContent).toMatch(/^Nothing to add/);
  });
});
