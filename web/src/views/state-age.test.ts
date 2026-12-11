import { describe, expect, it } from "vitest";
import { stateAge } from "./state-age";

const NOW = Date.UTC(2026, 11, 7, 12);
const MINUTE = 60_000;

describe("stateAge", () => {
  it("says how long ago, more coarsely the longer it was", () => {
    expect(stateAge(NOW, NOW)).toBe("just now");
    expect(stateAge(NOW - 59_000, NOW)).toBe("just now");
    expect(stateAge(NOW - 2 * MINUTE, NOW)).toBe("2 min ago");
    expect(stateAge(NOW - 90 * MINUTE, NOW)).toBe("1 h ago");
    expect(stateAge(NOW - 30 * 60 * MINUTE, NOW)).toBe("yesterday");
    expect(stateAge(NOW - 3 * 24 * 60 * MINUTE, NOW)).toBe("3 days ago");
  });

  it("gives the date after a week", () => {
    expect(stateAge(Date.UTC(2026, 10, 20, 12), NOW)).toMatch(/20/);
  });

  it("calls a state saved before times were kept earlier, and one from the future just now", () => {
    expect(stateAge(undefined, NOW)).toBe("earlier");
    expect(stateAge(NOW + 5000, NOW)).toBe("just now");
  });
});
