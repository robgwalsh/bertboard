import { describe, expect, it } from "vitest";
import { fakePad } from "../test/platform";
import { buttonBits } from "./actions";
import { DEFAULT_BINDINGS, DEFAULT_CONTROLLER, bindKey } from "./bindings";
import { Button, buttonName, withoutOpposites } from "./buttons";
import { ActionEdges, activeControl, controlLabel, padActions } from "./gamepad";
import { Keyboard, keyLabel } from "./keyboard";

describe("Keyboard", () => {
  it("presses the buttons of held keys", () => {
    const keyboard = new Keyboard(DEFAULT_BINDINGS.keyboard);
    expect(keyboard.press("KeyX")).toBe("A");
    expect(keyboard.press("Enter")).toBe("Start");
    expect(keyboard.buttons()).toBe(Button.A | Button.Start);
    expect(keyboard.release("KeyX")).toBe("A");
    expect(keyboard.buttons()).toBe(Button.Start);
  });

  it("ignores keys that are not bound", () => {
    const keyboard = new Keyboard(DEFAULT_BINDINGS.keyboard);
    expect(keyboard.press("KeyQ")).toBeUndefined();
    expect(keyboard.release("KeyQ")).toBeUndefined();
    expect(keyboard.buttons()).toBe(0);
  });

  it("keeps Select held until both shift keys are up", () => {
    const keyboard = new Keyboard(DEFAULT_BINDINGS.keyboard);
    keyboard.press("ShiftLeft");
    keyboard.press("ShiftRight");
    keyboard.release("ShiftLeft");
    expect(keyboard.buttons()).toBe(Button.Select);
    expect(keyboard.holds("Select")).toBe(true);
    keyboard.releaseAll();
    expect(keyboard.buttons()).toBe(0);
    expect(keyboard.holds("Select")).toBe(false);
  });

  it("holds the emulator's controls apart from the console's buttons", () => {
    const keyboard = new Keyboard(DEFAULT_BINDINGS.keyboard);
    expect(keyboard.press("Backspace")).toBe("Rewind");
    expect(keyboard.holds("Rewind")).toBe(true);
    expect(keyboard.buttons()).toBe(0);
  });

  it("plays a held key through new bindings", () => {
    const keyboard = new Keyboard(DEFAULT_BINDINGS.keyboard);
    keyboard.press("KeyX");
    keyboard.rebind(bindKey(DEFAULT_BINDINGS, "KeyX", "B")?.keyboard ?? new Map());
    expect(keyboard.buttons()).toBe(Button.B);
  });
});

describe("keyLabel", () => {
  it("prints keys as they are labelled", () => {
    expect(keyLabel("KeyM")).toBe("M");
    expect(keyLabel("Digit4")).toBe("4");
    expect(keyLabel("Numpad8")).toBe("Num 8");
    expect(keyLabel("ControlRight")).toBe("Control");
    expect(keyLabel("ArrowLeft")).toBe("←");
    expect(keyLabel("Space")).toBe("Space");
    expect(keyLabel("Minus")).toBe("-");
    expect(keyLabel("Equal")).toBe("=");
  });
});

describe("buttonName", () => {
  it("names each button", () => {
    expect(buttonName(Button.Select)).toBe("Select");
    expect(buttonName(Button.Right)).toBe("Right");
  });
});

describe("padActions", () => {
  const buttons = (pad: ReturnType<typeof fakePad>) =>
    buttonBits(padActions(pad, DEFAULT_CONTROLLER));

  it("maps the standard layout's face buttons by position", () => {
    expect(buttons(fakePad(0, [1]))).toBe(Button.A);
    expect(buttons(fakePad(0, [0]))).toBe(Button.B);
    expect(buttons(fakePad(0, [8, 9]))).toBe(Button.Select | Button.Start);
  });

  it("reads the D-pad and the left stick", () => {
    expect(buttons(fakePad(0, [12, 15]))).toBe(Button.Up | Button.Right);
    expect(buttons(fakePad(0, [], [-0.9, 0.7]))).toBe(Button.Left | Button.Down);
    expect(buttons(fakePad(0, [], [0.3, -0.3]))).toBe(0);
  });

  it("reads the bumpers and triggers as the emulator's controls", () => {
    expect([...padActions(fakePad(0, [4, 7]), DEFAULT_CONTROLLER)]).toEqual([
      "LoadState",
      "Faster",
    ]);
  });

  it("copes with pads that have fewer buttons and axes", () => {
    const pad = { ...fakePad(0), buttons: [{ pressed: true }], axes: [] };
    expect(buttons(pad)).toBe(Button.B);
  });
});

describe("ActionEdges", () => {
  it("tells what each pad started and stopped doing since its last poll", () => {
    const edges = new ActionEdges();
    expect(edges.update(0, new Set(["SaveState", "A"]))).toEqual({
      pressed: ["SaveState", "A"],
      released: [],
    });
    expect(edges.update(0, new Set(["SaveState"]))).toEqual({ pressed: [], released: ["A"] });
    expect(edges.update(1, new Set(["SaveState"]))).toEqual({
      pressed: ["SaveState"],
      released: [],
    });
  });

  it("forgets pads that were unplugged", () => {
    const edges = new ActionEdges();
    edges.update(0, new Set(["Faster"]));
    edges.keepOnly(new Set());
    expect(edges.update(0, new Set(["Faster"])).pressed).toEqual(["Faster"]);
  });
});

describe("activeControl", () => {
  it("finds a button pressed since the pad was at rest", () => {
    expect(activeControl(fakePad(0, [3, 5]), fakePad(0, [3]))).toEqual({
      kind: "button",
      index: 5,
    });
    expect(activeControl(fakePad(0, [3]), fakePad(0, [3]))).toBeUndefined();
  });

  it("finds an axis leaning away from rest", () => {
    expect(activeControl(fakePad(0, [], [0, 0.8]), fakePad(0))).toEqual({
      kind: "axis",
      index: 1,
      direction: 1,
    });
    expect(activeControl(fakePad(0, [], [-0.6, 0]), fakePad(0))).toEqual({
      kind: "axis",
      index: 0,
      direction: -1,
    });
  });

  it("does not take a trigger resting at -1 for a press", () => {
    const resting = fakePad(0, [], [0, 0, -1]);
    expect(activeControl(fakePad(0, [], [0, 0, -1]), resting)).toBeUndefined();
    expect(activeControl(fakePad(0, [], [0, 0, 0.9]), resting)).toEqual({
      kind: "axis",
      index: 2,
      direction: 1,
    });
  });
});

describe("controlLabel", () => {
  it("names a standard pad's controls by place, and others by number", () => {
    expect(controlLabel({ kind: "button", index: 0 }, true)).toBe("Bottom face button");
    expect(controlLabel({ kind: "axis", index: 1, direction: -1 }, true)).toBe("Left stick up");
    expect(controlLabel({ kind: "button", index: 0 }, false)).toBe("Button 0");
    expect(controlLabel({ kind: "axis", index: 1, direction: -1 }, false)).toBe("Axis 1 −");
    expect(controlLabel({ kind: "button", index: 40 }, true)).toBe("Button 40");
  });
});

describe("withoutOpposites", () => {
  it("drops a direction pressed with its opposite", () => {
    expect(withoutOpposites(Button.Left | Button.Right | Button.A)).toBe(Button.A);
    expect(withoutOpposites(Button.Up | Button.Left)).toBe(Button.Up | Button.Left);
  });
});
