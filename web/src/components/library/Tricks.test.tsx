// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { STUDIES, TRICKS } from "../../tricks/catalogue";
import { Tricks } from "./Tricks";

beforeAll(() => {
  // jsdom has dialogs without their methods.
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute("open");
  };
});

afterEach(cleanup);

describe("Tricks", () => {
  it("lists the case studies and the tricks games are known for", () => {
    render(<Tricks onClose={vi.fn()} />);
    expect(screen.getByRole("heading", { level: 2, name: "Tricks" })).toBeDefined();
    for (const study of STUDIES) {
      expect(screen.getByRole("button", { name: new RegExp(study.title) })).toBeDefined();
    }
    for (const trick of TRICKS) {
      expect(screen.getByRole("heading", { name: trick.title })).toBeDefined();
    }
  });

  it("opens a case study, and comes back to the list", () => {
    const [study] = STUDIES;
    if (study === undefined) {
      throw new Error("no case study");
    }
    render(<Tricks onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: new RegExp(study.title) }));
    expect(screen.getByRole("heading", { level: 2, name: study.title })).toBeDefined();
    expect(screen.queryByRole("heading", { name: "Case studies" })).toBeNull();
    for (const section of study.sections) {
      expect(screen.getByRole("heading", { name: section.title })).toBeDefined();
    }

    fireEvent.click(screen.getByRole("button", { name: "Tricks" }));
    expect(screen.getByRole("heading", { name: "Case studies" })).toBeDefined();
  });

  it("closes by its cross", () => {
    const onClose = vi.fn();
    render(<Tricks onClose={onClose} />);
    fireEvent.click(screen.getByRole("button", { name: "Close Tricks" }));
    expect(onClose).toHaveBeenCalled();
  });
});
