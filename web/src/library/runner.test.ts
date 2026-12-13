import { IDBFactory } from "fake-indexeddb";
import { beforeAll, describe, expect, it } from "vitest";
import { directAssembler } from "../assembler/assembler";
import type { Toolchain } from "../assembler/toolchain";
import type { EmulatorModule } from "../emulator";
import type { OpenedFile } from "../files";
import { indexedDbStore } from "../project/browser-store";
import { romKey } from "../saves";
import { Session } from "../session";
import { loadTestToolchain } from "../test/cc65";
import { FakePlatform } from "../test/platform";
import { BACKDROP_PROGRAM, nromImage } from "../test/rom";
import { loadTestModule } from "../test/wasm";
import { Workbench } from "../workbench";
import { gameRunner } from "./runner";

let wasm: EmulatorModule;
let toolchain: Toolchain;

beforeAll(async () => {
  [wasm, toolchain] = await Promise.all([loadTestModule(), loadTestToolchain()]);
});

function opened(path: string, contents: Uint8Array<ArrayBuffer> | string): OpenedFile {
  const file = new File([contents], path);
  return { file, path, size: file.size };
}

describe("gameRunner", () => {
  it("says which ROM it started, or that it started none", async () => {
    const session = new Session(wasm, new FakePlatform());
    const workbench = new Workbench(
      session,
      directAssembler(toolchain),
      indexedDbStore(new IDBFactory()),
    );
    const runner = gameRunner(session, workbench);
    const rom = nromImage(BACKDROP_PROGRAM);
    const key = await romKey(rom);
    expect(await runner.open([opened("game.nes", rom)])).toBe(key);
    expect(await runner.open([opened("game.nes", rom)]), "the same game again").toBe(key);

    expect(await runner.open([opened("bad.nes", "not a ROM")])).toBeUndefined();
    expect(session.getState().program?.key, "the old game runs on").toBe(key);
    expect(await runner.open([opened("broken.s", "  lda nowhere\n")])).toBeUndefined();
    session.dispose();
  });
});
