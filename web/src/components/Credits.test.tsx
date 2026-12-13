// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Credits, Notices } from "./Credits";

afterEach(cleanup);

describe("Credits", () => {
  it("opens CREDITS.md in a new tab", () => {
    render(<Credits className="button" />);
    const link = screen.getByRole("link", { name: "Credits" });
    expect(link.getAttribute("href")).toBe(
      "https://github.com/robgwalsh/bertboard/blob/main/CREDITS.md",
    );
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noreferrer");
    expect(link.className).toBe("button");
  });
});

describe("Notices", () => {
  it("opens the assembler's licence notices in a new tab", () => {
    render(<Notices />);
    const link = screen.getByRole("link", { name: "Licence notices" });
    expect(link.getAttribute("href")).toMatch(/NOTICES\.txt$/);
    expect(link.getAttribute("target")).toBe("_blank");
  });
});
