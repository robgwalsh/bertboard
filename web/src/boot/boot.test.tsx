// @vitest-environment jsdom
// start.tsx's platform opens IndexedDB when imported; jsdom has none.
import "fake-indexeddb/auto";
import { act } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { starter } from "../start";
import { type Starter, boot } from "./boot";
import { type Failure, showFailure } from "./failure";
import { mount } from "./mount";

let root: HTMLElement;

beforeEach(() => {
  root = document.createElement("div");
  root.textContent = "Loading the emulator core…";
  document.body.append(root);
  // Each failure is logged; keep the test output quiet, and check it.
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  root.remove();
  vi.restoreAllMocks();
});

function panel(): HTMLElement {
  const shown = root.querySelector<HTMLElement>("[role=alert]");
  if (shown === null) {
    throw new Error(`no failure shown; the page holds: ${root.textContent}`);
  }
  return shown;
}

function title(): string | null {
  return panel().querySelector("h1")?.textContent ?? null;
}

describe("showFailure", () => {
  it("shows what failed, the error and its stack, and reloads", () => {
    const reload = vi.fn();
    const error = new Error("server sent JSON");
    showFailure(
      root,
      { title: "It broke", explanation: "Reload.", error, detail: "Components:\n  at App" },
      reload,
    );
    expect(root.textContent).not.toContain("Loading");
    expect(panel().getAttribute("aria-labelledby")).toBe("boot-failure-title");
    expect(title()).toBe("It broke");
    expect(panel().querySelector(".boot-failure__explanation")?.textContent).toBe("Reload.");
    expect(panel().querySelector(".boot-failure__message")?.textContent).toBe("server sent JSON");
    const details = panel().querySelector(".boot-failure__details pre")?.textContent ?? "";
    expect(details).toContain("server sent JSON");
    expect(details).toContain("Components:\n  at App");
    expect(console.error).toHaveBeenCalledWith("It broke", error);

    panel().querySelector("button")?.click();
    expect(reload).toHaveBeenCalledOnce();
  });

  it("shows anything thrown as text, never as markup, and leaves out empty details", () => {
    showFailure(
      root,
      { title: "It broke", explanation: "", error: '<img src=x onerror="alert(1)">' },
      vi.fn(),
    );
    expect(panel().querySelector("img")).toBeNull();
    expect(panel().querySelector(".boot-failure__message")?.textContent).toBe(
      '<img src=x onerror="alert(1)">',
    );
    expect(panel().querySelector("details")).toBeNull();
  });

  it("names an error that has no message", () => {
    showFailure(root, { title: "It broke", explanation: "", error: new TypeError() }, vi.fn());
    expect(panel().querySelector(".boot-failure__message")?.textContent).toBe("TypeError");
  });
});

describe("boot", () => {
  it("says when the app's code could not be loaded", async () => {
    await boot(
      root,
      () => Promise.reject(new TypeError("Failed to fetch dynamically imported module")),
      vi.fn(),
    );
    expect(title()).toBe("The app's code could not be loaded");
    expect(panel().textContent).toContain("Failed to fetch dynamically imported module");
  });

  it("says when the app could not start", async () => {
    await boot(
      root,
      () => Promise.resolve(() => Promise.reject(new Error("no IndexedDB"))),
      vi.fn(),
    );
    expect(title()).toBe("The app could not start");
  });

  it("starts the app, which reports later failures itself", async () => {
    let report: ((failure: Failure) => void) | undefined;
    const start: Starter = (container, fail) => {
      container.textContent = "the app";
      report = fail;
      return Promise.resolve();
    };
    const reload = vi.fn();
    await boot(root, () => Promise.resolve(start), reload);
    expect(root.textContent).toBe("the app");

    report?.({ title: "Later", explanation: "", error: new Error("late") });
    expect(title()).toBe("Later");
    panel().querySelector("button")?.click();
    expect(reload).toHaveBeenCalledOnce();
  });
});

describe("mount", () => {
  function Broken(): never {
    throw new Error("drawing failed");
  }

  it("saves first, then shows a crash while drawing in place of the app", async () => {
    const order: string[] = [];
    const failures: Failure[] = [];
    // Not in act(), which would throw the error at the test: as in the app,
    // React passes it to onUncaughtError.
    mount(
      root,
      <Broken />,
      (failure) => {
        order.push("shown");
        failures.push(failure);
        showFailure(root, failure, vi.fn());
      },
      () => {
        order.push("saved");
      },
    );
    await vi.waitFor(() => {
      expect(order).toEqual(["saved", "shown"]);
    });
    expect(title()).toBe("The app stopped");
    const [failure] = failures;
    expect(failure?.error).toEqual(new Error("drawing failed"));
    expect(failure?.detail).toMatch(/^Components:[\s\S]*Broken/);
  });

  it("draws the app when nothing goes wrong", () => {
    const fail = vi.fn();
    act(() => {
      mount(root, <p>the app</p>, fail, vi.fn());
    });
    expect(root.textContent).toBe("the app");
    expect(fail).not.toHaveBeenCalled();
  });
});

describe("starter", () => {
  it("says when the emulator core could not be loaded", async () => {
    await boot(
      root,
      () => Promise.resolve(starter(() => Promise.reject(new Error("CompileError: bad magic")))),
      vi.fn(),
    );
    expect(title()).toBe("The emulator core could not be loaded");
    expect(panel().textContent).toContain("CompileError: bad magic");
  });
});
