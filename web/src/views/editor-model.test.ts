import { describe, expect, it } from "vitest";
import type { BuildResult } from "../assembler/toolchain";
import type { ProjectEntry } from "../workbench";
import { buildNotice, mainFile, placeDiagnostics, problemsByFile } from "./editor-model";

function entries(...paths: string[]): ProjectEntry[] {
  return paths.map((path) => ({ path, editable: !/\.(chr|dmc)$/.test(path), size: 1 }));
}

function result(changes: Partial<BuildResult>): BuildResult {
  return {
    rom: new Uint8Array(24_592),
    romName: "hello.nes",
    debugInfo: "",
    log: "",
    diagnostics: [],
    ...changes,
  };
}

describe("mainFile", () => {
  it("opens the source named after the linker config first", () => {
    expect(
      mainFile(entries("famistudio_ca65.s", "megablast.cfg", "megablast.chr", "megablast.s")),
    ).toBe("megablast.s");
    expect(mainFile(entries("nes.cfg", "b.s", "a.s"))).toBe("b.s");
    expect(mainFile(entries("tiles.chr", "notes.txt"))).toBe("notes.txt");
    expect(mainFile(entries("tiles.chr"))).toBeUndefined();
  });
});

describe("placeDiagnostics", () => {
  it("ties each diagnostic to the project file it names", () => {
    const placed = placeDiagnostics(
      [
        { severity: "error", file: "neslib.s", line: 3, message: "a" },
        { severity: "error", file: undefined, line: undefined, message: "b" },
      ],
      entries("megablast.s", "lib/neslib.s"),
    );
    expect(placed.map((diagnostic) => diagnostic.path)).toEqual(["lib/neslib.s", undefined]);
  });
});

describe("buildNotice", () => {
  it("speaks only while building or after a failure", () => {
    expect(buildNotice(undefined, undefined)).toBeUndefined();
    expect(buildNotice("building", result({}))).toBe("Building…");
    expect(
      buildNotice(
        "built",
        result({ diagnostics: [{ severity: "warning", file: "a.s", line: 1, message: "w" }] }),
      ),
    ).toBeUndefined();
    expect(
      buildNotice(
        "failed",
        result({
          rom: undefined,
          diagnostics: [
            { severity: "error", file: "a.s", line: 1, message: "e" },
            { severity: "error", file: "a.s", line: 2, message: "e" },
          ],
        }),
      ),
    ).toBe("Build failed: 2 errors.");
    expect(buildNotice("failed", result({ rom: undefined, diagnostics: [] }))).toBe(
      "Build failed: 1 error.",
    );
  });
});

describe("problemsByFile", () => {
  it("counts each file's errors and warnings, leaving out notes and messages about no file", () => {
    const at = (path: string | undefined, severity: "error" | "warning" | "note") => ({
      path,
      severity,
      file: path,
      line: 1,
      message: "",
    });
    const counts = problemsByFile([
      at("main.s", "error"),
      at("main.s", "error"),
      at("main.s", "warning"),
      at("main.s", "note"),
      at("nes.cfg", "warning"),
      at(undefined, "error"),
    ]);
    expect([...counts]).toEqual([
      ["main.s", { errors: 2, warnings: 1 }],
      ["nes.cfg", { errors: 0, warnings: 1 }],
    ]);
  });
});
