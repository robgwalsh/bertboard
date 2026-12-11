import { zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import type { OpenedFile } from "../files";
import { expandArchives } from "./archive";
import { encodeText, projectFromFiles } from "./project";

function opened(path: string, contents: Uint8Array<ArrayBuffer> | string): OpenedFile {
  const file = new File([contents], path.slice(path.lastIndexOf("/") + 1));
  return { file, path, size: file.size };
}

async function contents(files: readonly OpenedFile[]) {
  return Promise.all(
    files.map(async ({ path, file }) => ({ path, data: new Uint8Array(await file.arrayBuffer()) })),
  );
}

describe("project archives", () => {
  it("opens a zipped project folder with its name and files", async () => {
    const tiles = new Uint8Array([0, 1, 2, 255]);
    const project = {
      name: "game",
      files: new Map([
        ["game.s", encodeText('.include "lib/macros.s"\n')],
        ["lib/macros.s", encodeText("; macros\n")],
        ["game.chr", tiles],
      ]),
    };
    const zip = zipSync(
      Object.fromEntries(Array.from(project.files, ([path, data]) => [`game/${path}`, data])),
    );

    const files = await expandArchives([opened("game.zip", zip)]);
    expect(files.map((file) => file.path).sort()).toEqual([
      "game/game.chr",
      "game/game.s",
      "game/lib/macros.s",
    ]);
    expect(projectFromFiles("fallback", await contents(files))).toEqual(project);
  });

  it("leaves out folders and macOS resource forks", async () => {
    const zip = zipSync({
      "rom/": new Uint8Array(),
      "rom/game.nes": new Uint8Array([0x4e, 0x45, 0x53, 0x1a]),
      "__MACOSX/rom/._game.nes": new Uint8Array([1]),
    });
    const files = await expandArchives([opened("rom.zip", zip)]);
    expect(files.map((file) => file.path)).toEqual(["rom/game.nes"]);
    expect(files[0]?.size).toBe(4);
  });

  it("passes other files through, and says which file is not a zip", async () => {
    const rom = opened("game.nes", new Uint8Array([1, 2, 3]));
    expect(await expandArchives([rom])).toEqual([rom]);
    await expect(expandArchives([opened("broken.zip", "not a zip")])).rejects.toThrow(
      /^broken\.zip could not be read as a \.zip file: /,
    );
  });
});
