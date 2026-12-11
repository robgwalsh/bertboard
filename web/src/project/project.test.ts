import { describe, expect, it } from "vitest";
import {
  type Project,
  decodeText,
  encodeText,
  includesOf,
  isText,
  planBuild,
  projectFromFiles,
  resolvePath,
} from "./project";

function project(files: Record<string, string>): Project {
  return {
    name: "test",
    files: new Map(Object.entries(files).map(([path, text]) => [path, encodeText(text)])),
  };
}

describe("planBuild", () => {
  it("assembles only the sources nothing includes", () => {
    const result = planBuild(
      project({
        "megablast.s": '.include "neslib.s"\n  .INCLUDE "lib/sound.s" ; music\n',
        "neslib.s": '.include "macros.s"\n',
        "macros.s": "",
        "lib/sound.s": "",
        "megablast.cfg": "",
        "megablast.chr": "",
      }),
    );
    expect(result).toEqual({
      ok: true,
      plan: { units: ["megablast.s"], config: "megablast.cfg", output: "megablast.nes" },
    });
  });

  it("finds an include beside the file that includes it", () => {
    const result = planBuild(
      project({ "src/main.s": '.include "util.s"', "src/util.s": "", "nes.cfg": "" }),
    );
    expect(result.ok && result.plan.units).toEqual(["src/main.s"]);
  });

  it("links several units, naming the ROM after the config", () => {
    const result = planBuild(project({ "a.s": "", "b.s": "", "game.cfg": "" }));
    expect(result).toEqual({
      ok: true,
      plan: { units: ["a.s", "b.s"], config: "game.cfg", output: "game.nes" },
    });
  });

  it("picks the config named after the source when there are several", () => {
    const result = planBuild(project({ "hello.s": "", "hello.cfg": "", "other.cfg": "" }));
    expect(result.ok && result.plan.config).toBe("hello.cfg");
  });

  it("explains why a project cannot be built", () => {
    expect(planBuild(project({ "game.cfg": "" }))).toEqual({
      ok: false,
      reason: "The project has no assembly source (.s or .asm).",
    });
    expect(planBuild(project({ "game.s": "" }))).toMatchObject({
      ok: false,
      reason: "The project has no linker config (.cfg) for ld65.",
    });
    expect(planBuild(project({ "game.s": "", "a.cfg": "", "b.cfg": "" }))).toMatchObject({
      ok: false,
      reason: expect.stringContaining("several linker configs (a.cfg, b.cfg)") as unknown,
    });
  });
});

describe("includesOf", () => {
  it("reads .include directives, but not ones in comments", () => {
    expect(includesOf('  .include "a.s"\n; .include "b.s"\n\t.Include\t"c.inc"')).toEqual([
      "a.s",
      "c.inc",
    ]);
  });
});

describe("projectFromFiles", () => {
  it("names the project after the folder its files share, and leaves out output and hidden files", () => {
    const file = (path: string) => ({ path, data: encodeText(path) });
    const opened = projectFromFiles("fallback", [
      file("CH16/megablast.s"),
      file("CH16/megablast.nes"),
      file("CH16/megablast.dbg"),
      file("CH16/megablast.map.txt"),
      file("CH16/.git/config"),
      file("CH16/lib/neslib.s"),
    ]);
    expect(opened.name).toBe("CH16");
    expect([...opened.files.keys()]).toEqual(["megablast.s", "lib/neslib.s"]);
    expect(decodeText(opened.files.get("lib/neslib.s") ?? new Uint8Array())).toBe(
      "CH16/lib/neslib.s",
    );
  });

  it("keeps paths as they are when the files share no folder", () => {
    const opened = projectFromFiles("hello", [
      { path: "hello.s", data: new Uint8Array() },
      { path: "nes.cfg", data: new Uint8Array() },
    ]);
    expect(opened.name).toBe("hello");
    expect([...opened.files.keys()]).toEqual(["hello.s", "nes.cfg"]);
  });
});

describe("resolvePath", () => {
  it("finds the file the tools name, by path or by an unambiguous name", () => {
    const paths = ["main.s", "lib/neslib.s", "a/util.s", "b/util.s"];
    expect(resolvePath("main.s", paths)).toBe("main.s");
    expect(resolvePath("./lib/../lib/neslib.s", paths)).toBe("lib/neslib.s");
    expect(resolvePath("neslib.s", paths)).toBe("lib/neslib.s");
    expect(resolvePath("util.s", paths), "ambiguous").toBeUndefined();
    expect(resolvePath("missing.s", paths)).toBeUndefined();
  });
});

describe("isText", () => {
  it("tells sources and configs from binary files", () => {
    expect(["a.s", "b.INC", "c.cfg", "d.asm"].map(isText)).toEqual([true, true, true, true]);
    expect(["a.chr", "b.dmc", "c.nes"].map(isText)).toEqual([false, false, false]);
  });
});
