import { describe, expect, it } from "vitest";
import { FramePacer, NTSC_FRAME_RATE } from "./pacer";

describe("FramePacer", () => {
  it("runs at the NTSC rate", () => {
    expect(NTSC_FRAME_RATE).toBeCloseTo(60.0988, 4);
  });

  it("runs one frame straight away, then keeps the rate on a 60 Hz display", () => {
    const pacer = new FramePacer();
    expect(pacer.framesDue(0)).toBe(1);
    let frames = 0;
    for (let refresh = 1; refresh <= 600; refresh++) {
      frames += pacer.framesDue((refresh * 1000) / 60);
    }
    expect(frames).toBe(600);
  });

  it("runs every other refresh on a 120 Hz display", () => {
    const pacer = new FramePacer(60);
    pacer.framesDue(0);
    const due = [1, 2, 3, 4].map((refresh) => pacer.framesDue((refresh * 1000) / 120 + 0.01));
    expect(due).toEqual([0, 1, 0, 1]);
  });

  it("does not race to catch up after a stall", () => {
    const pacer = new FramePacer(60, 3);
    pacer.framesDue(0);
    expect(pacer.framesDue(5000)).toBe(3);
    expect(pacer.framesDue(5000 + 1000 / 60 + 0.01)).toBe(1);
  });

  it("starts afresh after a reset", () => {
    const pacer = new FramePacer(60);
    pacer.framesDue(0);
    pacer.reset();
    expect(pacer.framesDue(10_000)).toBe(1);
  });
});
