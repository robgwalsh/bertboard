import { beforeAll, describe, expect, it } from "vitest";
import type { EmulatorModule } from "../emulator";
import { Session } from "../session";
import { FakePlatform } from "../test/platform";
import { BACKDROP_PROGRAM, TONE_PROGRAM, nromImage } from "../test/rom";
import { loadTestModule } from "../test/wasm";
import { logPlays } from "./play-log";

let wasm: EmulatorModule;

beforeAll(async () => {
  wasm = await loadTestModule();
});

/** Opens `program` in `session`; returns its ROM's key. */
async function open(session: Session, program: readonly number[]): Promise<string | undefined> {
  const file = new File([nromImage(program)], "game.nes");
  await session.open([{ file, path: "game.nes", size: file.size }]);
  return session.getState().program?.key;
}

describe("logPlays", () => {
  it("reports a game as it starts and as it stops, however it was opened", async () => {
    const platform = new FakePlatform();
    const session = new Session(wasm, platform);
    const played: string[] = [];
    const take = () => played.splice(0);
    const log = logPlays(session, (rom) => played.push(rom));

    const first = await open(session, BACKDROP_PROGRAM);
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(take(), "started").toEqual([first]);
    platform.refresh(0);
    expect(take(), "not at every frame").toEqual([]);
    log.flush();
    expect(take(), "the page is going away").toEqual([first]);

    session.pause();
    expect(take(), "paused").toEqual([first]);
    log.flush();
    expect(take(), "nothing runs").toEqual([]);
    session.play();
    expect(take(), "carried on").toEqual([first]);

    const second = await open(session, TONE_PROGRAM);
    expect(second).not.toBe(first);
    expect(take(), "one left for another").toEqual([first, second]);
    session.close();
    expect(take(), "closed").toEqual([second]);

    log.stop();
    await open(session, BACKDROP_PROGRAM);
    expect(take()).toEqual([]);
    session.dispose();
  });
});
