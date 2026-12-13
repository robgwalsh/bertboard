// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { EmulatorModule } from "../emulator";
import { INSTRUCTIONS } from "../instructions/dictionary";
import { Session } from "../session";
import { FakePlatform } from "../test/platform";
import { loadTestModule } from "../test/wasm";
import { InstructionDictionary } from "./InstructionDictionary";
import { SessionContext } from "./session-context";

let wasm: EmulatorModule;
let session: Session;

beforeAll(async () => {
  wasm = await loadTestModule();
  // jsdom has dialogs without their methods, and does not scroll.
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute("open");
  };
});

const scrollIntoView = vi.fn<(this: Element) => void>();

beforeEach(() => {
  session = new Session(wasm, new FakePlatform());
  Element.prototype.scrollIntoView = scrollIntoView;
});

afterEach(() => {
  cleanup();
  session.dispose();
  scrollIntoView.mockClear();
});

/** Opens the dictionary, at `asked` if given; returns what its closing calls. */
function open(asked?: string) {
  const onClose = vi.fn<() => void>();
  render(
    <SessionContext value={session}>
      <InstructionDictionary asked={asked} onClose={onClose} />
    </SessionContext>,
  );
  return onClose;
}

/** The names of the instructions listed, in order. */
function listed(): (string | null)[] {
  return [...document.querySelectorAll(".instruction h4")].map((name) => name.textContent);
}

function search(text: string): void {
  fireEvent.change(screen.getByRole("searchbox", { name: "Search the instructions" }), {
    target: { value: text },
  });
}

/** The row of the instruction called `name`. */
function row(name: string): HTMLElement {
  const found = screen.getByRole("heading", { level: 4, name }).closest("li");
  if (found === null) {
    throw new Error(`no row for ${name}`);
  }
  return found;
}

describe("InstructionDictionary", () => {
  it("lists every instruction by what it is for, ready to search", () => {
    open();
    expect(listed()).toEqual(INSTRUCTIONS.map(({ name }) => name));
    expect(document.activeElement).toBe(screen.getByRole("searchbox"));
    expect(screen.getByRole("heading", { name: "How to read an instruction" })).toBeDefined();
    expect(scrollIntoView).not.toHaveBeenCalled();

    const ldx = row("LDX");
    expect(ldx.textContent).toContain("Load X");
    expect(within(ldx).getByTitle("Immediate: the number 5 itself").textContent).toBe("#$05");
    expect(ldx.textContent).toContain("Negative, Zero flags");
    expect(row("STA").textContent).toContain("no flags");
    expect(
      within(ldx).getByRole("link", { name: "LDX on the NESdev wiki" }).getAttribute("href"),
    ).toBe("https://www.nesdev.org/wiki/Instruction_reference#LDX");
  });

  it("finds instructions by name or by what they do, the best match first", () => {
    open();
    search("load");
    expect(listed().slice(0, 3)).toEqual(["LDA", "LDX", "LDY"]);
    expect(screen.queryByRole("heading", { name: "How to read an instruction" })).toBeNull();
    search("xor");
    expect(listed()).toEqual(["EOR"]);
    expect(screen.getByRole("status").textContent).toBe(
      `1 of ${String(INSTRUCTIONS.length)} instructions`,
    );
    search("banana");
    expect(listed()).toEqual([]);
    expect(screen.getByText("No instruction matches “banana”.")).toBeDefined();
  });

  it("shows one kind of instruction, and searches within it", () => {
    open();
    act(() => {
      screen.getByRole("button", { name: "Compare", pressed: false }).click();
    });
    expect(listed()).toEqual(["CMP", "CPX", "CPY", "BIT"]);
    search("cpx");
    expect(listed()).toEqual(["CPX"]);
    search("");
    act(() => {
      screen.getByRole("button", { name: "All", pressed: false }).click();
    });
    expect(listed()).toHaveLength(INSTRUCTIONS.length);
  });

  it("opens at the instruction asked for, marked", () => {
    open("LSR");
    expect(scrollIntoView.mock.contexts).toEqual([row("LSR")]);
    expect(row("LSR").classList).toContain("instruction--asked");
    expect(document.querySelectorAll(".instruction--asked")).toHaveLength(1);
  });

  it("closes from its cross", () => {
    const onClose = open();
    act(() => {
      screen.getByRole("button", { name: "Close the Instruction Dictionary" }).click();
    });
    expect(onClose).toHaveBeenCalled();
  });
});
