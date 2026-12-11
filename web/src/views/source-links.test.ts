import { describe, expect, it } from "vitest";
import { linkSources } from "./source-links";

const file = (name: string) => ({ name, size: 0, hasLines: true });

describe("linkSources", () => {
  it("finds each source file among the documents, by path or by its only name", () => {
    const links = linkSources(
      [file("megablast.s"), file("./lib/neslib.s"), file("megablast.chr"), file("gone.s")],
      ["lib/neslib.s", "megablast.cfg", "megablast.s"],
    );
    expect(links.pathOf(0)).toBe("megablast.s");
    expect(links.pathOf(1)).toBe("lib/neslib.s");
    expect(links.pathOf(2)).toBeUndefined();
    expect(links.pathOf(3)).toBeUndefined();
    expect(links.pathOf(9)).toBeUndefined();
    expect(links.fileOf("lib/neslib.s")).toBe(1);
    expect(links.fileOf("megablast.cfg")).toBeUndefined();
  });
});
