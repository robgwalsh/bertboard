// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { download } from "../download";
import type { EmulatorModule } from "../emulator";
import { Session } from "../session";
import { FakePlatform } from "../test/platform";
import { BACKDROP_PROGRAM, nromImage } from "../test/rom";
import { loadTestModule } from "../test/wasm";
import { DownloadMenu } from "./DownloadMenu";
import { SessionContext } from "./session-context";

vi.mock("../download", () => ({ download: vi.fn() }));

let wasm: EmulatorModule;

beforeAll(async () => {
  wasm = await loadTestModule();
});

beforeEach(() => {
  vi.mocked(download).mockClear();
});

afterEach(cleanup);

function rendered() {
  const platform = new FakePlatform();
  platform.states.now = Date.UTC(2026, 0, 1);
  const session = new Session(wasm, platform);
  render(
    <SessionContext value={session}>
      <DownloadMenu />
    </SessionContext>,
  );
  const start = (image: Uint8Array<ArrayBuffer>) =>
    act(async () => {
      const path = "games/game.nes";
      await session.open([{ file: new File([image], "game.nes"), path, size: image.length }]);
      platform.refresh(0);
    });
  return { session, start };
}

const button = () => screen.getByRole<HTMLButtonElement>("button", { name: "Download" });

/** Opens the menu; returns what it offers. */
function offered(): HTMLElement[] {
  fireEvent.click(button());
  return screen.getAllByRole("menuitem");
}

function choose(name: string): void {
  fireEvent.click(screen.getByRole("menuitem", { name }));
}

describe("DownloadMenu", () => {
  it("has nothing to offer while nothing is open", async () => {
    const { session, start } = rendered();
    expect(button().disabled).toBe(true);
    await start(nromImage(BACKDROP_PROGRAM));
    expect(button().disabled).toBe(false);
    act(() => {
      session.close();
    });
    expect(button().disabled).toBe(true);
    session.dispose();
  });

  it("downloads the ROM, the only thing a game without saves has", async () => {
    const { session, start } = rendered();
    const image = nromImage(BACKDROP_PROGRAM);
    await start(image);
    expect(offered().map((item) => item.textContent)).toEqual(["Download ROM"]);
    choose("Download ROM");
    expect(download).toHaveBeenCalledWith("game.nes", image);
    expect(screen.queryByRole("menu"), "choosing closes it").toBeNull();
    session.dispose();
  });

  it("downloads the battery save and the saved states once there are some", async () => {
    const { session, start } = rendered();
    const image = nromImage(BACKDROP_PROGRAM);
    image[6] = (image[6] ?? 0) | 0b0000_0010;
    await start(image);
    await act(() => session.saveState());

    expect(offered().map((item) => item.textContent)).toEqual([
      "Download ROM",
      "Download battery save",
      "Download saved state",
    ]);
    choose("Download battery save");
    expect(download).toHaveBeenLastCalledWith("game.sav", expect.any(Uint8Array));

    offered();
    choose("Download saved state");
    await waitFor(() => {
      expect(download).toHaveBeenLastCalledWith("game.state", expect.any(Uint8Array));
    });

    await act(() => session.saveState());
    offered();
    choose("Download saved states");
    await waitFor(() => {
      expect(download).toHaveBeenLastCalledWith("game-states.zip", expect.any(Uint8Array));
    });
    session.dispose();
  });
});
