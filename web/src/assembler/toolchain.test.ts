import { existsSync } from "node:fs";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import type { EmulatorModule } from "../emulator";
import { ControllerPort } from "../emulator";
import { Button } from "../input/buttons";
import { type Project, encodeText, projectFromFiles } from "../project/project";
import { templateProject } from "../project/template";
import { loadTestToolchain } from "../test/cc65";
import { loadTestModule } from "../test/wasm";
import { type Toolchain, build } from "./toolchain";

let toolchain: Toolchain;
let wasm: EmulatorModule;

beforeAll(async () => {
  [toolchain, wasm] = await Promise.all([loadTestToolchain(), loadTestModule()]);
});

/** A project of the given sources, linked with the template's config. */
function project(sources: Record<string, string>): Project {
  const config = templateProject("blank").files.get("nes.cfg") ?? new Uint8Array();
  return {
    name: "test",
    files: new Map([
      ...Object.entries(sources).map(([path, text]): [string, Uint8Array] => [
        path,
        encodeText(text),
      ]),
      ["main.cfg", config],
    ]),
  };
}

/** The picture's pixel at `x`, `y`, as `#rrggbb`. */
function pixel(picture: Uint8ClampedArray, x: number, y: number): string {
  const at = (y * 256 + x) * 4;
  return `#${Array.from(picture.subarray(at, at + 3), (channel) => channel.toString(16).padStart(2, "0")).join("")}`;
}

/** The leftmost column of the picture showing the face's yellow, if any. */
function faceColumn(picture: Uint8ClampedArray, yellow: string): number | undefined {
  for (let x = 0; x < 256; x++) {
    for (let y = 0; y < 240; y++) {
      if (pixel(picture, x, y) === yellow) {
        return x;
      }
    }
  }
  return undefined;
}

describe("build", () => {
  it("builds the tutorial into a ROM that runs, with debug information", () => {
    const result = build(toolchain, templateProject("tutorial"));
    expect(result.diagnostics).toEqual([]);
    expect(result.romName).toBe("hello.nes");
    const rom = result.rom ?? new Uint8Array();
    expect(rom.length).toBe(16 + 16 * 1024 + 8 * 1024);
    expect(Array.from(rom.subarray(0, 4))).toEqual([0x4e, 0x45, 0x53, 0x1a]);
    expect(result.debugInfo).toMatch(/^version\tmajor=2/);

    const emulator = wasm.start(rom);
    emulator.loadDebugInfo(result.debugInfo ?? "");
    for (let i = 0; i < 4; i++) {
      emulator.runFrame();
    }
    // The face starts in the middle of the screen, yellow on blue.
    const before = emulator.snapshot().picture;
    const yellow = pixel(before, 128, 120);
    expect(yellow).not.toBe(pixel(before, 0, 0));
    const start = faceColumn(before, yellow);

    emulator.setButtons(ControllerPort.One, Button.Right);
    for (let i = 0; i < 10; i++) {
      emulator.runFrame();
    }
    const moved = faceColumn(emulator.snapshot().picture, yellow);
    expect(emulator.sourceFiles().map((file) => file.name)).toContain("hello.s");
    emulator.free();
    expect(start).toBeDefined();
    // A pixel a frame, but the picture shows the sprites copied at the
    // vblank before it, so it is a frame behind.
    expect(moved).toBe((start ?? 0) + 9);
  });

  it("builds the blank project into a ROM that draws its backdrop and reads the pad", () => {
    const result = build(toolchain, templateProject("blank"));
    expect(result.diagnostics).toEqual([]);
    expect(result.romName).toBe("game.nes");
    const emulator = wasm.start(result.rom ?? new Uint8Array());
    emulator.loadDebugInfo(result.debugInfo ?? "");
    for (let i = 0; i < 4; i++) {
      emulator.runFrame();
    }
    const { picture, events } = emulator.snapshot();
    emulator.free();
    // Colour $02, dark blue, everywhere: the backdrop and no tiles yet.
    expect(new Set(Array.from({ length: 240 }, (_, y) => pixel(picture, y, y)))).toEqual(
      new Set([pixel(picture, 0, 0)]),
    );
    expect(pixel(picture, 0, 0)).not.toBe("#000000");
    // The game loop ran this frame: it strobed the controller.
    const strobes = Array.from(events.addrs).filter((addr) => addr === 0x4016);
    expect(strobes.length).toBeGreaterThan(0);
  });

  it("reports the assembler's errors by file and line, and makes no ROM", () => {
    const result = build(
      toolchain,
      project({ "main.s": '.include "lib.s"\n  lda #1\n', "lib.s": "  sta $2000\n  frobnicate\n" }),
    );
    expect(result.rom).toBeUndefined();
    expect(result.diagnostics).toEqual([
      expect.objectContaining({ severity: "error", file: "lib.s", line: 2 }),
    ]);
    expect(result.log).toContain("lib.s:2: Error:");

    expect(
      build(toolchain, project({ "main.s": "  lda #1\n  jmp nowhere\n" })).diagnostics,
    ).toEqual([
      { severity: "error", file: "main.s", line: 2, message: "Symbol ‘nowhere’ is undefined" },
    ]);
  });

  it("reports the linker's errors", () => {
    const result = build(toolchain, project({ "main.s": '.segment "NOWHERE"\n  .byte 1\n' }));
    expect(result.rom).toBeUndefined();
    // After warnings about the config's segments this program leaves unused.
    expect(result.diagnostics.at(-1)).toEqual({
      severity: "error",
      file: undefined,
      line: undefined,
      message: "Missing memory area assignment for segment ‘NOWHERE’",
    });
  });

  it("explains a project it cannot build", () => {
    const result = build(toolchain, { name: "empty", files: new Map() });
    expect(result.rom).toBeUndefined();
    expect(result.diagnostics[0]?.message).toMatch(/no assembly source/);
  });
});

const BOOK = join(process.cwd(), "..", "tests", "roms", "book");

// The chapters built by scripts/build-book-roms.sh with the native tools.
describe.skipIf(!existsSync(BOOK))("the book's chapters", () => {
  it("build to the same bytes as the native ca65 and ld65", async () => {
    const chapters = (await readdir(BOOK)).filter((name) => /^CH\d+$/.test(name));
    expect(chapters.length).toBeGreaterThan(10);
    for (const chapter of chapters) {
      const folder = join(BOOK, chapter);
      const names = await readdir(folder);
      const files = await Promise.all(
        names.map(async (name) => ({
          path: `${chapter}/${name}`,
          data: new Uint8Array(await readFile(join(folder, name))),
        })),
      );
      const result = build(toolchain, projectFromFiles(chapter, files));
      expect(result.diagnostics, chapter).toEqual([]);
      const native = new Uint8Array(await readFile(join(folder, result.romName)));
      expect(result.rom, chapter).toEqual(native);
    }
  });
});
