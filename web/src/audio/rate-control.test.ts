import { describe, expect, it } from "vitest";
import { TARGET_LATENCY_SECONDS, rateScale } from "./rate-control";

describe("rateScale", () => {
  it("leaves the rate alone on target", () => {
    expect(rateScale(TARGET_LATENCY_SECONDS)).toBe(1);
  });

  it("makes more samples when the queue runs low, and fewer when it fills", () => {
    expect(rateScale(0.025)).toBeCloseTo(1.0025);
    expect(rateScale(0)).toBeCloseTo(1.005);
    expect(rateScale(0.075)).toBeCloseTo(0.9975);
  });

  it("never changes the rate by more than half a percent", () => {
    expect(rateScale(10)).toBeCloseTo(0.995);
  });
});
