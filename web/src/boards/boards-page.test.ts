import { describe, expect, it } from "vitest";
import { loadTestModule } from "../test/wasm";
import { boardsPage, features } from "./boards-page";
import { BOARD_ENTRIES, entryById } from "./catalogue";

describe("docs/boards.md", () => {
  it("is written from the Board Library and the boards the core runs", async () => {
    const module = await loadTestModule();
    await expect(boardsPage(BOARD_ENTRIES, module.boards)).toMatchFileSnapshot(
      "../../../docs/boards.md",
    );
  });

  it("marks the boards the core runs, and counts them", async () => {
    const module = await loadTestModule();
    const page = boardsPage(BOARD_ENTRIES, module.boards);
    expect(page).toMatch(/\| ✅ \| \[GxROM\]\(https:\/\/www\.nesdev\.org\/wiki\/GxROM\) \|/);
    expect(page).toContain("|  | [MMC5 (ExROM)]");
    expect(page).toContain(`of the ${String(BOARD_ENTRIES.length)} boards`);
    expect(page).toContain("| 78 | Holy Diver |");
  });

  it("names what is on a board beyond its ROMs", () => {
    const say = (id: string) => {
      const entry = entryById(id);
      return entry === undefined ? undefined : features(entry.diagram);
    };
    expect(say("nrom")).toBe("fixed mirroring");
    expect(say("mmc3-txrom")).toContain("IRQ");
  });
});
