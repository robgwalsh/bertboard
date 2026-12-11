import { describe, expect, it } from "vitest";
import { matchSources, pickProgram, pickSave } from "./loader";

function file(path: string, size = 1): { path: string; size: number } {
  return { path, size };
}

describe("pickSave", () => {
  it("prefers the save named after the ROM, else takes the only one", () => {
    const rom = file("games/zelda.nes");
    expect(pickSave([rom, file("other.sav"), file("games/zelda.sav")], rom)).toEqual(
      file("games/zelda.sav"),
    );
    expect(pickSave([rom, file("Zelda (USA).SAV")], rom)).toEqual(file("Zelda (USA).SAV"));
    expect(pickSave([rom, file("a.sav"), file("b.sav")], rom)).toBeUndefined();
    expect(pickSave([file("a.sav")], undefined)).toEqual(file("a.sav"));
    expect(pickSave([rom], rom)).toBeUndefined();
  });
});

describe("pickProgram", () => {
  it("finds the ROM and its debug file in a dropped folder", () => {
    const files = [
      file("CH16/megablast.s"),
      file("CH16/megablast.dbg"),
      file("CH16/megablast.nes"),
      file("CH16/megablast.map.txt"),
    ];
    expect(pickProgram(files)).toEqual({
      rom: file("CH16/megablast.nes"),
      debug: file("CH16/megablast.dbg"),
    });
  });

  it("prefers the ROM that has a debug file", () => {
    const files = [file("a.nes"), file("b.nes"), file("b.dbg")];
    expect(pickProgram(files)?.rom).toEqual(file("b.nes"));
  });

  it("pairs a lone debug file with the ROM whatever their names", () => {
    expect(pickProgram([file("game.nes"), file("debug.dbg")])?.debug).toEqual(file("debug.dbg"));
  });

  it("runs a ROM without debug information", () => {
    expect(pickProgram([file("GAME.NES")])).toEqual({ rom: file("GAME.NES"), debug: undefined });
  });

  it("needs a ROM", () => {
    expect(pickProgram([file("megablast.s")])).toBeUndefined();
  });
});

describe("matchSources", () => {
  const needed = [
    { name: "megablast.s", size: 100, hasLines: true },
    { name: "megablast.chr", size: 8192, hasLines: false },
    { name: "lib/neslib.s", size: 50, hasLines: true },
    { name: "macros.s", size: 20, hasLines: true },
  ];

  it("finds sources by path, then by name, and skips binary includes", () => {
    const files = [
      file("CH16/megablast.s", 100),
      file("CH16/megablast.chr", 8192),
      file("CH16/neslib.s", 50),
      file("CH16/lib/neslib.s", 50),
    ];
    const match = matchSources(needed, files);
    expect(match.found).toEqual([
      file("CH16/megablast.s", 100),
      undefined,
      file("CH16/lib/neslib.s", 50),
      undefined,
    ]);
    expect(match.missing).toEqual(["macros.s"]);
    expect(match.stale).toEqual([]);
  });

  it("notices sources that changed since the build", () => {
    const match = matchSources(needed.slice(0, 1), [file("megablast.s", 99)]);
    expect(match.found).toEqual([file("megablast.s", 99)]);
    expect(match.stale).toEqual(["megablast.s"]);
  });
});
