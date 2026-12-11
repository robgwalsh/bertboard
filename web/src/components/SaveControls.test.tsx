// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { download } from "../download";
import type { EmulatorModule } from "../emulator";
import { romKey } from "../saves";
import { Session } from "../session";
import { FakePlatform } from "../test/platform";
import { BACKDROP_PROGRAM, nromImage } from "../test/rom";
import { loadTestModule } from "../test/wasm";
import { SaveControls } from "./SaveControls";
import { SessionContext } from "./session-context";

vi.mock("../download", () => ({ download: vi.fn() }));

let wasm: EmulatorModule;

beforeAll(async () => {
  wasm = await loadTestModule();
  // jsdom has dialogs without their methods.
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute("open");
  };
});

afterEach(cleanup);

/** {@link BACKDROP_PROGRAM} on a cartridge with a battery. */
function batteryImage(): Uint8Array<ArrayBuffer> {
  const image = nromImage(BACKDROP_PROGRAM);
  image[6] = (image[6] ?? 0) | 0b0000_0010;
  return image;
}

async function started(image: Uint8Array<ArrayBuffer>) {
  const platform = new FakePlatform();
  const session = new Session(wasm, platform);
  await session.open([
    { file: new File([image], "game.nes"), path: "game.nes", size: image.length },
  ]);
  render(
    <SessionContext value={session}>
      <SaveControls />
    </SessionContext>,
  );
  return { session, platform };
}

describe("SaveControls", () => {
  it("shows nothing for a cartridge without a battery", async () => {
    const { session } = await started(nromImage(BACKDROP_PROGRAM));
    expect(screen.queryByRole("button", { name: "Battery save" })).toBeNull();
    session.dispose();
  });

  it("downloads, loads and, once confirmed, erases the save", async () => {
    const { session, platform } = await started(batteryImage());
    fireEvent.click(screen.getByRole("button", { name: "Battery save" }));
    const dialog = screen.getByRole("dialog", { name: "Battery save" });

    fireEvent.click(within(dialog).getByRole("button", { name: "Download .sav" }));
    expect(download).toHaveBeenCalledWith("game.sav", expect.any(Uint8Array));

    const sav = new Uint8Array(0x2000).fill(3);
    const input = dialog.querySelector("input[type=file]");
    if (input === null) {
      throw new Error("no file input");
    }
    await act(async () => {
      fireEvent.change(input, { target: { files: [new File([sav], "mine.sav")] } });
      await waitFor(() => {
        expect(session.saveFile()?.bytes[0]).toBe(3);
      });
    });
    const key = await romKey(batteryImage());
    expect(platform.saves.games.get(key)?.ram[0]).toBe(3);

    fireEvent.click(screen.getByRole("button", { name: "Battery save" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Erase save…" }));
    expect(within(dialog).getByRole("alert").textContent).toMatch(/^Erase the save/);
    fireEvent.click(within(dialog).getByRole("button", { name: "Keep it" }));
    expect(within(dialog).queryByRole("alert")).toBeNull();
    expect(platform.saves.games.has(key)).toBe(true);

    fireEvent.click(within(dialog).getByRole("button", { name: "Erase save…" }));
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Erase save" }));
      await waitFor(() => {
        expect(session.saveFile()?.bytes[0]).toBe(0);
      });
    });
    expect(platform.saves.games.has(key)).toBe(false);
    expect(dialog.hasAttribute("open")).toBe(false);
    session.dispose();
  });
});
