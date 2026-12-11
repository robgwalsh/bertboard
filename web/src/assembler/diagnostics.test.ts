import { describe, expect, it } from "vitest";
import { parseDiagnostics } from "./diagnostics";

describe("parseDiagnostics", () => {
  it("reads located messages and the tools' own, in order", () => {
    const output = [
      "megablast.s:2: Error: Expected ‘:’ after identifier to form a label but found ‘bar’",
      "lib/neslib.s:40: Warning: Suspicious address expression",
      "megablast.s:7: Note: Macro was defined here",
      "ld65: Error: Cannot open input file ‘game.o’: No such file or directory",
      "ca65: Cannot open input file ‘missing.s’: No such file or directory",
      "Internal assembler error: something broke",
      "an ordinary line of output",
      "",
    ].join("\n");
    expect(parseDiagnostics(output)).toEqual([
      {
        severity: "error",
        file: "megablast.s",
        line: 2,
        message: "Expected ‘:’ after identifier to form a label but found ‘bar’",
      },
      {
        severity: "warning",
        file: "lib/neslib.s",
        line: 40,
        message: "Suspicious address expression",
      },
      { severity: "note", file: "megablast.s", line: 7, message: "Macro was defined here" },
      {
        severity: "error",
        file: undefined,
        line: undefined,
        message: "Cannot open input file ‘game.o’: No such file or directory",
      },
      {
        severity: "error",
        file: undefined,
        line: undefined,
        message: "Cannot open input file ‘missing.s’: No such file or directory",
      },
      {
        severity: "error",
        file: undefined,
        line: undefined,
        message: "Internal assembler error: something broke",
      },
    ]);
  });

  it("reads linker config errors, which name the config file", () => {
    expect(parseDiagnostics("nes.cfg:12: Error: Attribute expected\r\n")).toEqual([
      { severity: "error", file: "nes.cfg", line: 12, message: "Attribute expected" },
    ]);
  });
});
