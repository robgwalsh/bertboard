import { describe, expect, it } from "vitest";
import {
  DEFAULT_BINDINGS,
  bindControl,
  bindKey,
  controlsFor,
  keysFor,
  parseBindings,
  serializeBindings,
  unbindControls,
  unbindKeys,
  type Bindings,
} from "./bindings";

/** Fails the test, rather than carrying on, if a binding was refused. */
function bound(bindings: Bindings | undefined): Bindings {
  expect(bindings).toBeDefined();
  return bindings ?? DEFAULT_BINDINGS;
}

describe("bindKey", () => {
  it("makes the key the only one doing that action", () => {
    const bindings = bound(bindKey(DEFAULT_BINDINGS, "KeyS", "Select"));
    expect(keysFor(bindings, "Select")).toEqual(["KeyS"]);
    expect(bindings.keyboard.has("ShiftLeft")).toBe(false);
  });

  it("moves a key from whatever it did before", () => {
    const bindings = bound(bindKey(DEFAULT_BINDINGS, "KeyX", "SaveState"));
    expect(keysFor(bindings, "A")).toEqual([]);
    expect(keysFor(bindings, "SaveState")).toEqual(["KeyX"]);
    expect(keysFor(bindings, "LoadState")).toEqual(["F4"]);
  });

  it("binds the emulator's own controls like buttons", () => {
    const bindings = bound(bindKey(DEFAULT_BINDINGS, "KeyP", "Pause"));
    expect(keysFor(bindings, "Pause")).toEqual(["KeyP"]);
    expect(bindings.keyboard.has("Space")).toBe(false);
  });

  it("refuses the keys the page and its dialogs use", () => {
    expect(bindKey(DEFAULT_BINDINGS, "Tab", "A")).toBeUndefined();
    expect(bindKey(DEFAULT_BINDINGS, "Delete", "B")).toBeUndefined();
    expect(bindKey(DEFAULT_BINDINGS, "Escape", "Rewind")).toBeUndefined();
  });
});

describe("bindControl", () => {
  it("replaces every control of the action, and moves the control from another", () => {
    const left = { kind: "axis", index: 0, direction: -1 } as const;
    const bindings = bindControl(DEFAULT_BINDINGS, left, "Up");
    expect(controlsFor(bindings, "Up")).toEqual([left]);
    expect(controlsFor(bindings, "Left")).toEqual([{ kind: "button", index: 14 }]);
  });

  it("starts with the bumpers on the saved state and the triggers on the speed", () => {
    expect(controlsFor(DEFAULT_BINDINGS, "SaveState")).toEqual([{ kind: "button", index: 5 }]);
    expect(controlsFor(DEFAULT_BINDINGS, "LoadState")).toEqual([{ kind: "button", index: 4 }]);
    expect(controlsFor(DEFAULT_BINDINGS, "Slower")).toEqual([{ kind: "button", index: 6 }]);
    expect(controlsFor(DEFAULT_BINDINGS, "Faster")).toEqual([{ kind: "button", index: 7 }]);
    expect(controlsFor(DEFAULT_BINDINGS, "Rewind")).toEqual([]);
  });
});

describe("unbinding", () => {
  it("leaves an action with no key, and the other keys alone", () => {
    const bindings = unbindKeys(DEFAULT_BINDINGS, "SaveState");
    expect(keysFor(bindings, "SaveState")).toEqual([]);
    expect(keysFor(bindings, "LoadState")).toEqual(["F4"]);
  });

  it("leaves an action with no pad control, and the other controls alone", () => {
    const bindings = unbindControls(DEFAULT_BINDINGS, "SaveState");
    expect(controlsFor(bindings, "SaveState")).toEqual([]);
    expect(controlsFor(bindings, "LoadState")).toEqual([{ kind: "button", index: 4 }]);
  });

  it("is what is stored, so it survives a visit rather than returning to the default", () => {
    const bindings = unbindControls(unbindKeys(DEFAULT_BINDINGS, "SaveState"), "SaveState");
    expect(parseBindings(serializeBindings(bindings))).toEqual(bindings);
  });
});

describe("parseBindings", () => {
  it("reads back what it wrote", () => {
    const keys = bound(bindKey(DEFAULT_BINDINGS, "KeyK", "Mute"));
    const bindings = bindControl(keys, { kind: "axis", index: 3, direction: 1 }, "Rewind");
    expect(parseBindings(serializeBindings(bindings))).toEqual(bindings);
  });

  it("uses the defaults when nothing usable was stored", () => {
    expect(parseBindings(null)).toBe(DEFAULT_BINDINGS);
    expect(parseBindings("{")).toBe(DEFAULT_BINDINGS);
    expect(parseBindings("[]")).toBe(DEFAULT_BINDINGS);
    expect(parseBindings('{"keyboard":{},"controller":[]}')).toBe(DEFAULT_BINDINGS);
    // The form before the schemes, which bound keys per player.
    expect(parseBindings('{"keys":[["KeyK",2,"A"]],"pads":[]}')).toBe(DEFAULT_BINDINGS);
  });

  it("drops entries it could not have written", () => {
    const bindings = parseBindings(
      JSON.stringify({
        keyboard: [["KeyK", "A"], ["KeyJ", "Turbo"], ["Tab", "A"], ["KeyL", 2, "A"], "KeyH"],
        controller: [
          ["button", 4, "LoadState"],
          ["button", -1, "A"],
          ["axis", 0, 2, "Left"],
          ["hat", 0, "Up"],
        ],
      }),
    );
    expect([...bindings.keyboard]).toEqual([["KeyK", "A"]]);
    expect(bindings.controller).toEqual([
      { control: { kind: "button", index: 4 }, action: "LoadState" },
    ]);
  });
});
