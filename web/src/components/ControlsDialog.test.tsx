// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { EmulatorModule } from "../emulator";
import {
  DEFAULT_BINDINGS,
  DEFAULT_CONTROLLER,
  DEFAULT_KEYBOARD,
  controlsFor,
  keysFor,
} from "../input/bindings";
import type { Action } from "../input/actions";
import { SETTLE_MS } from "../input/control-listener";
import { axisControl } from "../input/gamepad";
import { KEYBOARD } from "../input/players";
import { Session } from "../session";
import { FakePlatform, fakePad } from "../test/platform";
import { loadTestModule } from "../test/wasm";
import { ControlsDialog } from "./ControlsDialog";
import { SessionContext } from "./session-context";

let wasm: EmulatorModule;

beforeAll(async () => {
  wasm = await loadTestModule();
  // jsdom has dialogs without their methods.
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };
});

afterEach(cleanup);

/** Shows the controls of a session on `platform`, with the dialog open. */
function opened(platform = new FakePlatform()) {
  const session = new Session(wasm, platform);
  render(
    <SessionContext value={session}>
      <ControlsDialog />
    </SessionContext>,
  );
  act(() => {
    screen.getByRole("button", { name: /^Controls/ }).click();
  });
  const dialog = screen.getByRole("dialog", { name: "Controls" });
  return { session, platform, dialog };
}

describe("ControlsDialog", () => {
  it("closes from its X, and from a click outside it but not inside", () => {
    const { dialog } = opened();
    expect(within(dialog).queryByRole("button", { name: "Close" })).toBeNull();
    act(() => {
      within(dialog).getByRole("button", { name: "Close the controls" }).click();
    });
    expect(dialog.hasAttribute("open")).toBe(false);

    act(() => {
      screen.getByRole("button", { name: /^Controls/ }).click();
    });
    // jsdom lays nothing out, so the dialog's box is empty and a point off
    // it is on the backdrop; a click on its contents is inside.
    const heading = within(dialog).getByRole("heading", { name: "Controls" });
    fireEvent.mouseDown(heading, { clientX: 40, clientY: 40 });
    fireEvent.click(heading, { clientX: 40, clientY: 40 });
    expect(dialog.hasAttribute("open")).toBe(true);
    // A press inside let go outside, as when dragging, keeps it open.
    fireEvent.mouseDown(heading, { clientX: 40, clientY: 40 });
    fireEvent.click(dialog, { clientX: 40, clientY: 40 });
    expect(dialog.hasAttribute("open")).toBe(true);
    act(() => {
      fireEvent.mouseDown(dialog, { clientX: 40, clientY: 40 });
      fireEvent.click(dialog, { clientX: 40, clientY: 40 });
    });
    expect(dialog.hasAttribute("open")).toBe(false);
  });

  it("binds the key pressed after choosing an action", () => {
    const { session, dialog } = opened();
    const cell = within(dialog).getByRole("button", { name: "Save state on the keyboard: F2" });
    act(() => {
      cell.click();
    });
    expect(cell.getAttribute("aria-pressed")).toBe("true");
    expect(within(dialog).getByRole("status").textContent).toBe(
      "Press a key for Save state. Escape cancels.",
    );

    fireEvent.keyDown(cell, { code: "KeyX" });
    expect(
      within(dialog).getByRole("button", { name: "Save state on the keyboard: X" }),
    ).toBeDefined();
    expect(within(dialog).getByRole("button", { name: "A on the keyboard: no key" })).toBeDefined();
    expect(keysFor(session.getState().bindings, "SaveState")).toEqual(["KeyX"]);
    expect(within(dialog).getByRole("status").textContent).toMatch(/^Click a binding/);
  });

  it("leaves an action unset with Delete, chosen or only focused, and with Leave unset", () => {
    const { session, dialog } = opened();
    const bound = (action: Action) => keysFor(session.getState().bindings, action);
    const binding = (name: string) => within(dialog).getByRole("button", { name });

    fireEvent.keyDown(binding("Save state on the keyboard: F2"), { code: "Delete" });
    expect(bound("SaveState")).toEqual([]);
    expect(binding("Save state on the keyboard: no key").textContent).toBe("Not set");

    fireEvent.click(binding("Load state on the keyboard: F4"));
    fireEvent.keyDown(binding("Load state on the keyboard: F4"), { code: "Delete" });
    expect(bound("LoadState")).toEqual([]);
    expect(within(dialog).getByRole("status").textContent).toMatch(/^Click a binding/);

    fireEvent.click(binding("Mute on the keyboard: M"));
    fireEvent.click(binding("Leave unset"));
    expect(bound("Mute")).toEqual([]);
  });

  it("sets every key in turn", () => {
    const { session, dialog } = opened();
    const status = () => within(dialog).getByRole("status").textContent;
    fireEvent.click(within(dialog).getByRole("button", { name: "Set keyboard" }));
    expect(status()).toBe("Press a key for Up, 1 of 15. Escape stops.");
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Up on the keyboard: ↑");

    const press = (code: string, repeat = false) => {
      fireEvent.keyDown(document.activeElement ?? dialog, { code, repeat });
    };
    press("KeyW");
    expect(status()).toBe("Press a key for Down, 2 of 15. Escape stops.");
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Down on the keyboard: ↓");
    // Held down, a key is still one press.
    press("KeyW", true);
    expect(status()).toMatch(/Down/);
    press("KeyS");
    // Left keeps its key, and Right is left without one.
    fireEvent.click(within(dialog).getByRole("button", { name: "Skip" }));
    expect(status()).toMatch(/Right, 4 of 15/);
    press("Delete");
    for (const code of ["KeyK", "KeyJ", "KeyG", "KeyH", "KeyP", "KeyR", "Digit1", "Digit2"]) {
      press(code);
    }
    press("F6");
    press("F7");
    expect(status()).toBe("Press a key for Mute, 15 of 15. Escape stops.");
    press("KeyN");
    expect(status()).toMatch(/^Click a binding/);

    expect([...session.getState().bindings.keyboard]).toEqual([
      ["ArrowLeft", "Left"],
      ["KeyW", "Up"],
      ["KeyS", "Down"],
      ["KeyK", "A"],
      ["KeyJ", "B"],
      ["KeyG", "Select"],
      ["KeyH", "Start"],
      ["KeyP", "Pause"],
      ["KeyR", "Rewind"],
      ["Digit1", "Slower"],
      ["Digit2", "Faster"],
      ["F6", "SaveState"],
      ["F7", "LoadState"],
      ["KeyN", "Mute"],
    ]);
  });

  it("stops setting keys at Escape, keeping those set and the dialog open", () => {
    const { session, dialog } = opened();
    fireEvent.click(within(dialog).getByRole("button", { name: "Set keyboard" }));
    const press = (code: string, repeat = false) =>
      fireEvent.keyDown(document.activeElement ?? dialog, { code, repeat });
    press("KeyW");
    press("Escape");
    expect(within(dialog).getByRole("status").textContent).toMatch(/^Click a binding/);
    // Escape held on does not go on to close the dialog.
    expect(press("Escape", true)).toBe(false);
    expect(dialog.hasAttribute("open")).toBe(true);
    expect(keysFor(session.getState().bindings, "Up")).toEqual(["KeyW"]);
    expect(keysFor(session.getState().bindings, "Down")).toEqual(["ArrowDown"]);
  });

  it("sets every gamepad control in turn, each press counting once", async () => {
    const platform = new FakePlatform();
    platform.connect(fakePad(0));
    const { session, dialog } = opened(platform);
    const status = () => within(dialog).getByRole("status").textContent;
    fireEvent.click(within(dialog).getByRole("button", { name: "Set gamepad" }));
    expect(status()).toBe("Press a control on any gamepad for Up, 1 of 15. Escape stops.");

    platform.connect(fakePad(0, [], [0, -1]));
    await waitFor(() => {
      expect(status()).toMatch(/Down, 2 of 15/);
    });
    // The stick, still pushed up, then let go.
    await new Promise((done) => setTimeout(done, 50));
    platform.connect(fakePad(0));
    await new Promise((done) => setTimeout(done, 2 * SETTLE_MS));
    expect(status()).toMatch(/Down, 2 of 15/);
    platform.connect(fakePad(0, [], [0, 1]));
    await waitFor(() => {
      expect(status()).toMatch(/Left, 3 of 15/);
    });

    fireEvent.keyDown(document.activeElement ?? dialog, { code: "Escape" });
    const { bindings } = session.getState();
    expect(controlsFor(bindings, "Up")).toEqual([axisControl(1, -1)]);
    expect(controlsFor(bindings, "Down")).toEqual([axisControl(1, 1)]);
    expect(controlsFor(bindings, "Left")).toEqual(
      controlsFor({ ...bindings, controller: DEFAULT_CONTROLLER }, "Left"),
    );
  });

  it("refuses the keys that move between controls, and cancels with Escape without closing", () => {
    const { session, dialog } = opened();
    const cell = within(dialog).getByRole("button", { name: "Start on the keyboard: Enter" });
    act(() => {
      cell.click();
    });
    fireEvent.keyDown(cell, { code: "Tab" });
    expect(within(dialog).getByRole("status").textContent).toBe(
      "Tab is kept by the page. Choose another key.",
    );
    expect(cell.getAttribute("aria-pressed")).toBe("true");

    fireEvent.keyDown(cell, { code: "Escape" });
    expect(cell.getAttribute("aria-pressed")).toBe("false");
    expect(dialog.hasAttribute("open")).toBe(true);
    expect(session.getState().bindings).toBe(DEFAULT_BINDINGS);
  });

  it("says when no gamepad is connected, and waits for one to bind controls", () => {
    const { dialog } = opened();
    expect(within(dialog).getByText(/^No gamepad found\./)).toBeDefined();
    expect(screen.getByRole("button", { name: /^Controls/ }).textContent).toBe("Controls");
    expect(
      within(dialog).getByRole("button", { name: "Save state on the gamepad: Right bumper" }),
    ).toHaveProperty("disabled", true);
    expect(within(dialog).getByRole("button", { name: "Set gamepad" })).toHaveProperty(
      "disabled",
      true,
    );
  });

  it("chooses the device each player plays with", () => {
    const platform = new FakePlatform();
    platform.connect(fakePad(0, [], [0, 0], { id: "Odd pad", mapping: "" }));
    const { session, dialog } = opened(platform);
    expect(screen.getByRole("button", { name: /^Controls/ }).textContent).toBe("Controls · 1 pad");
    expect(within(dialog).getByTitle("Odd pad")).toBeDefined();
    expect(within(dialog).getByText(/does not know the layout of Gamepad 1/)).toBeDefined();

    const player1 = within(dialog).getByRole("combobox", { name: "Player 1 plays with" });
    expect(player1).toHaveProperty("value", "pad:0");
    fireEvent.change(player1, { target: { value: "keyboard" } });
    expect(session.getState().devices).toEqual({ 1: KEYBOARD, 2: { kind: "pad", index: 0 } });
    expect(within(dialog).getByRole("combobox", { name: "Player 2 plays with" })).toHaveProperty(
      "value",
      "pad:0",
    );

    act(() => {
      platform.connect(fakePad(1));
    });
    expect(screen.getByRole("button", { name: /^Controls/ }).textContent).toBe("Controls · 2 pads");
  });

  it("binds the pad control pressed after choosing an action, on any pad", async () => {
    const platform = new FakePlatform();
    platform.connect(fakePad(0));
    platform.connect(fakePad(1));
    const { session, dialog } = opened(platform);
    act(() => {
      within(dialog).getByRole("button", { name: "Rewind (hold) on the gamepad: nothing" }).click();
    });
    platform.connect(fakePad(1, [6]));
    await waitFor(() =>
      within(dialog).getByRole("button", { name: "Rewind (hold) on the gamepad: Left trigger" }),
    );
    expect(controlsFor(session.getState().bindings, "Slower")).toEqual([]);

    act(() => {
      within(dialog).getByRole("button", { name: "Reset gamepad" }).click();
    });
    expect(session.getState().bindings.controller).toBe(DEFAULT_CONTROLLER);
    act(() => {
      within(dialog).getByRole("button", { name: "Reset keyboard" }).click();
    });
    expect(session.getState().bindings.keyboard).toBe(DEFAULT_KEYBOARD);
  });
});
