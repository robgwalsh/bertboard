import { zipSync } from "fflate";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { directAssembler } from "./assembler/assembler";
import type { Toolchain } from "./assembler/toolchain";
import type { EmulatorModule } from "./emulator";
import type { OpenedFile } from "./files";
import { type ProjectStore, indexedDbStore } from "./project/browser-store";
import { decodeText, encodeText } from "./project/project";
import { Session } from "./session";
import { loadTestToolchain } from "./test/cc65";
import { FakePlatform } from "./test/platform";
import { BACKDROP_PROGRAM, nromImage } from "./test/rom";
import { loadTestModule } from "./test/wasm";
import { SAVE_DELAY_MS, Workbench } from "./workbench";

let wasm: EmulatorModule;
let toolchain: Toolchain;

beforeAll(async () => {
  [wasm, toolchain] = await Promise.all([loadTestModule(), loadTestToolchain()]);
});

afterEach(() => {
  vi.useRealTimers();
});

function opened(path: string, contents: Uint8Array<ArrayBuffer> | string): OpenedFile {
  const file = new File([contents], path.slice(path.lastIndexOf("/") + 1));
  return { file, path, size: file.size };
}

function setUp(store: ProjectStore = indexedDbStore(new IDBFactory())) {
  const session = new Session(wasm, new FakePlatform());
  const workbench = new Workbench(session, directAssembler(toolchain), store);
  return { session, workbench, store };
}

describe("Workbench", () => {
  it("starts the tutorial project, builds it and runs it with its source", async () => {
    const { session, workbench } = setUp();
    await workbench.create("tutorial");

    const { project, status, result } = workbench.getState();
    expect(project?.name).toBe("hello");
    expect(project?.files.map((file) => file.path)).toEqual(["hello.s", "nes.cfg"]);
    expect(status).toBe("built");
    expect(result?.diagnostics).toEqual([]);
    const { program, status: running } = session.getState();
    expect(running).toBe("running");
    expect(program?.romName).toBe("hello.nes");
    expect(program?.warnings).toEqual([]);
    expect(program?.files.map((file) => file.name)).toContain("hello.s");
    expect(program?.sources[0]?.[0]).toBe("; Hello, NES: a smiley face you move with the D-pad.");
    session.dispose();
  });

  it("starts a blank project that builds and runs", async () => {
    const { session, workbench } = setUp();
    await workbench.create("blank");
    const { project, status, result } = workbench.getState();
    expect(project?.name).toBe("game");
    expect(project?.files.map((file) => file.path)).toEqual(["game.s", "nes.cfg"]);
    expect(status).toBe("built");
    expect(result?.diagnostics).toEqual([]);
    expect(session.getState().program?.romName).toBe("game.nes");
    session.dispose();
  });

  it("reports build errors, keeping the last program running", async () => {
    const { session, workbench } = setUp();
    await workbench.create("tutorial");
    const text = workbench.text("hello.s") ?? "";
    workbench.edit("hello.s", text.replace("    sei", "    sei\n    lda nowhere"));

    await workbench.build();
    const { status, result } = workbench.getState();
    expect(status).toBe("failed");
    expect(result?.rom).toBeUndefined();
    expect(result?.diagnostics).toEqual([
      expect.objectContaining({ severity: "error", file: "hello.s" }),
    ]);
    expect(session.getState().program?.romName).toBe("hello.nes");
    session.dispose();
  });

  it("opens a folder of sources as a project, and a ROM as a program", async () => {
    const { session, workbench } = setUp();
    await workbench.create("tutorial");
    const hello = workbench.text("hello.s") ?? "";
    const config = workbench.text("nes.cfg") ?? "";

    await workbench.open([
      opened("game/game.s", hello),
      opened("game/game.cfg", config),
      opened("game/game.nes", "stale"),
      opened("game/.git/HEAD", "ref"),
    ]);
    expect(workbench.getState().project?.name).toBe("game");
    expect(workbench.getState().project?.files.map((file) => file.path)).toEqual([
      "game.cfg",
      "game.s",
    ]);
    expect(session.getState().program?.romName).toBe("game.nes");

    await workbench.open([opened("backdrop.nes", nromImage(BACKDROP_PROGRAM))]);
    expect(workbench.getState().project).toBeUndefined();
    expect(session.getState().program?.romName).toBe("backdrop.nes");
    session.dispose();
  });

  it("gives a lone .sav to the game running, keeping the project open", async () => {
    const { session, workbench } = setUp();
    await workbench.create("tutorial");
    await workbench.open([opened("game.sav", "save")]);
    expect(workbench.getState().project?.name).toBe("hello");
    expect(session.getState().error).toMatch(/^game\.sav is a battery save/);
    session.dispose();
  });

  it("opens a .zip of a project as the folder it holds", async () => {
    const { session, workbench } = setUp();
    await workbench.create("tutorial");
    const zip = zipSync({
      "edited/hello.s": encodeText(`; edited\n${workbench.text("hello.s") ?? ""}`),
      "edited/nes.cfg": encodeText(workbench.text("nes.cfg") ?? ""),
    });
    await workbench.open([opened("backdrop.nes", nromImage(BACKDROP_PROGRAM))]);

    await workbench.open([opened("edited.zip", zip)]);
    expect(workbench.getState().project?.name).toBe("edited");
    expect(workbench.text("hello.s")?.startsWith("; edited\n")).toBe(true);
    expect(workbench.getState().status).toBe("built");
    expect(session.getState().program?.romName).toBe("hello.nes");

    await workbench.open([opened("broken.zip", "not a zip")]);
    expect(session.getState().error).toMatch(/^broken\.zip could not be read as a \.zip file/);
    expect(session.getState().program?.romName, "the program keeps running").toBe("hello.nes");
    session.dispose();
  });

  it("opens sources it cannot build as a project, to show why", async () => {
    const { session, workbench } = setUp();
    await workbench.open([opened("lonely.s", "  nop\n")]);
    expect(workbench.getState().status).toBe("failed");
    expect(workbench.getState().result?.diagnostics[0]?.message).toMatch(/no linker config/);
    session.dispose();
  });

  it("keeps the project in the browser and reopens it on the next visit", async () => {
    // Only the save delay is faked: IndexedDB runs on the real event loop.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const store = indexedDbStore(new IDBFactory());
    const first = setUp(store);
    await first.workbench.create("tutorial");
    first.workbench.edit("hello.s", "; changed\n");
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS - 1);
    expect(decodeText((await store.load())?.files.get("hello.s") ?? new Uint8Array())).not.toBe(
      "; changed\n",
    );
    await vi.advanceTimersByTimeAsync(1);
    await vi.waitFor(async () => {
      const kept = await store.load();
      expect(decodeText(kept?.files.get("hello.s") ?? new Uint8Array())).toBe("; changed\n");
    });
    first.session.dispose();

    const second = setUp(store);
    await second.workbench.restore();
    expect(second.workbench.getState().saved).toBe("hello");
    await second.workbench.resume();
    expect(second.workbench.text("hello.s")).toBe("; changed\n");
    second.session.dispose();
  });

  it("saves a waiting edit at once when flushed, and nothing when none waits", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const saved: string[] = [];
    const store: ProjectStore = {
      load: () => Promise.resolve(undefined),
      save: (project) => {
        saved.push(decodeText(project.files.get("hello.s") ?? new Uint8Array()));
        return Promise.resolve();
      },
    };
    const { session, workbench } = setUp(store);
    await workbench.create("tutorial");
    saved.length = 0;
    await workbench.flushSave();
    expect(saved, "nothing was waiting").toEqual([]);

    workbench.edit("hello.s", "; changed\n");
    await workbench.flushSave();
    expect(saved).toEqual(["; changed\n"]);
    // The flush took the place of the delayed save.
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS);
    expect(saved).toEqual(["; changed\n"]);
    session.dispose();
  });

  it("closes the project and its program, saving a waiting edit first", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const saved: string[] = [];
    const store: ProjectStore = {
      load: () => Promise.resolve(undefined),
      save: (project) => {
        saved.push(decodeText(project.files.get("hello.s") ?? new Uint8Array()));
        return Promise.resolve();
      },
    };
    const { session, workbench } = setUp(store);
    await workbench.create("tutorial");
    workbench.edit("hello.s", "; changed\n");
    await workbench.close();
    expect(saved.at(-1)).toBe("; changed\n");
    const { project, status, saved: kept } = workbench.getState();
    expect(project).toBeUndefined();
    expect(status).toBeUndefined();
    expect(kept, "the project stays kept, to resume").toBe("hello");
    expect(session.getState().status).toBe("empty");
    expect(session.getState().program).toBeUndefined();
    session.dispose();
  });

  it("says when the project cannot be kept", async () => {
    const failing: ProjectStore = {
      load: () => Promise.reject(new Error("storage is off")),
      save: () => Promise.reject(new Error("quota exceeded")),
    };
    const { session, workbench } = setUp(failing);
    await workbench.restore();
    expect(workbench.getState().storageError).toBe("storage is off");
    await workbench.create("tutorial");
    expect(workbench.getState().storageError).toBe("quota exceeded");
    session.dispose();
  });

  it("drops a build overtaken by a newer one", async () => {
    const assembler = directAssembler(toolchain);
    let release: (() => void) | undefined;
    const session = new Session(wasm, new FakePlatform());
    // The first build waits until the test lets it finish.
    const workbench = new Workbench(
      session,
      {
        build: async (project) => {
          if (release === undefined) {
            await new Promise<void>((resolve) => {
              release = resolve;
            });
          }
          return assembler.build(project);
        },
      },
      indexedDbStore(new IDBFactory()),
    );
    const creating = workbench.create("tutorial");
    await vi.waitFor(() => {
      expect(release).toBeDefined();
    });

    workbench.edit("hello.s", "  lda nowhere\n");
    await workbench.build();
    expect(workbench.getState().status).toBe("failed");
    release?.();
    await creating;
    expect(workbench.getState().status, "the first build's result is dropped").toBe("failed");
    expect(session.getState().program).toBeUndefined();
    session.dispose();
  });
});
