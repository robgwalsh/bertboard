// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { isMobile, showNoMobile } from "./mobile";

const WINDOWS =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const MAC =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15";
const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const ANDROID =
  "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

describe("isMobile", () => {
  it("is true for phones and tablets", () => {
    expect(isMobile({ userAgent: IPHONE, maxTouchPoints: 5 })).toBe(true);
    expect(isMobile({ userAgent: ANDROID, maxTouchPoints: 5 })).toBe(true);
    expect(
      isMobile({ userAgent: MAC, maxTouchPoints: 5 }),
      "an iPad asking for desktop pages",
    ).toBe(true);
  });

  it("is false for computers, touch screens and all", () => {
    expect(isMobile({ userAgent: WINDOWS, maxTouchPoints: 0 })).toBe(false);
    expect(isMobile({ userAgent: WINDOWS, maxTouchPoints: 10 }), "a touch-screen laptop").toBe(
      false,
    );
    expect(isMobile({ userAgent: MAC, maxTouchPoints: 0 })).toBe(false);
  });
});

describe("showNoMobile", () => {
  it("replaces the loading screen with the message", () => {
    const root = document.createElement("div");
    root.textContent = "Loading the emulator core…";
    showNoMobile(root);
    expect(root.textContent).toBe("No mobile version yet");
  });
});
