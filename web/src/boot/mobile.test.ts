// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { isMobile, showNoMobile } from "./mobile";

describe("isMobile", () => {
  it("is true only when no pointer is fine", () => {
    expect(isMobile(() => false)).toBe(true);
    expect(isMobile((query) => query === "(any-pointer: fine)")).toBe(false);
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
