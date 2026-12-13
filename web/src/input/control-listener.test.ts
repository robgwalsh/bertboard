import { describe, expect, it } from "vitest";
import { fakePad } from "../test/platform";
import { ControlListener, SETTLE_MS } from "./control-listener";
import { axisControl, buttonControl } from "./gamepad";

describe("ControlListener", () => {
  it("hears a press once, and the next after the pad is let go", () => {
    const listener = new ControlListener([fakePad(0)]);
    expect(listener.poll(fakePad(0), 0)).toBeUndefined();
    expect(listener.poll(fakePad(0, [1]), 10)).toEqual(buttonControl(1));
    // Held, however long, it is the same press.
    expect(listener.poll(fakePad(0, [1]), 20)).toBeUndefined();
    expect(listener.poll(fakePad(0, [1]), 5000)).toBeUndefined();
    expect(listener.poll(fakePad(0), 5010)).toBeUndefined();
    expect(listener.poll(fakePad(0), 5010 + SETTLE_MS)).toBeUndefined();
    expect(listener.poll(fakePad(0, [1]), 5200)).toEqual(buttonControl(1));
  });

  it("does not hear a stick springing back past its middle", () => {
    const listener = new ControlListener([fakePad(0)]);
    expect(listener.poll(fakePad(0, [], [0, -1]), 0)).toEqual(axisControl(1, -1));
    expect(listener.poll(fakePad(0, [], [0, 0.6]), 10)).toBeUndefined();
    expect(listener.poll(fakePad(0, [], [0, 0.02]), 20)).toBeUndefined();
    expect(listener.poll(fakePad(0, [], [0, -0.02]), 20 + SETTLE_MS)).toBeUndefined();
    expect(listener.poll(fakePad(0, [], [0, 1]), 200)).toEqual(axisControl(1, 1));
  });

  it("does not hear a trigger falling to a rest the browser had not reported", () => {
    // Before its first press, the browser gives the trigger as 0.
    const listener = new ControlListener([fakePad(0, [], [0, 0, 0])]);
    expect(listener.poll(fakePad(0, [], [0, 0, 1]), 0)).toEqual(axisControl(2, 1));
    expect(listener.poll(fakePad(0, [], [0, 0, 0.3]), 10)).toBeUndefined();
    expect(listener.poll(fakePad(0, [], [0, 0, -1]), 20)).toBeUndefined();
    expect(listener.poll(fakePad(0, [], [0, 0, -1]), 20 + SETTLE_MS)).toBeUndefined();
    expect(listener.poll(fakePad(0, [], [0, 0, -1]), 300)).toBeUndefined();
    expect(listener.poll(fakePad(0, [], [0, 0, 1]), 310)).toEqual(axisControl(2, 1));
  });

  it("hears a control that was down at first once it is pressed again", () => {
    const listener = new ControlListener([fakePad(0, [3], [1, 0])]);
    expect(listener.poll(fakePad(0, [3], [1, 0]), 0)).toBeUndefined();
    expect(listener.poll(fakePad(0), 10)).toBeUndefined();
    expect(listener.poll(fakePad(0, [3]), 20)).toEqual(buttonControl(3));

    const stick = new ControlListener([fakePad(0, [], [1, 0])]);
    expect(stick.poll(fakePad(0), 0)).toBeUndefined();
    expect(stick.poll(fakePad(0), SETTLE_MS)).toBeUndefined();
    expect(stick.poll(fakePad(0, [], [1, 0]), 200)).toEqual(axisControl(0, 1));
  });

  it("does not hear a trigger resting at -1 let go before it was pressed far enough", () => {
    const listener = new ControlListener([fakePad(0, [], [0, 0, -1])]);
    for (const [poll, value] of [-0.5, 0, 0.3, 0, -0.5, -1].entries()) {
      expect(listener.poll(fakePad(0, [], [0, 0, value]), poll * 16)).toBeUndefined();
    }
    expect(listener.poll(fakePad(0, [], [0, 0, 1]), 500)).toEqual(axisControl(2, 1));
  });

  it("takes a pad it has not met as at rest", () => {
    const listener = new ControlListener([]);
    // Browsers show a pad only once one of its buttons is down.
    expect(listener.poll(fakePad(1, [0]), 0)).toBeUndefined();
    expect(listener.poll(fakePad(1, [0, 9]), 10)).toEqual(buttonControl(9));
  });
});
