import { beforeAll, describe, expect, it } from "vitest";
import { ControllerPort, type EmulatorModule } from "../emulator";
import { Button } from "../input/buttons";
import { AccessKind, NOT_ROM, type EventColumns } from "../trace/events";
import { padsProgram, nromImage } from "../test/rom";
import { loadTestModule } from "../test/wasm";
import { controllerFrame, polls, reportedBit } from "./controller-model";

/** One bus cycle: its kind, address and the byte that crossed. */
type Cycle = readonly [AccessKind, number, number];

function cycles(list: readonly Cycle[]): EventColumns {
  const count = list.length;
  return {
    count,
    cycles: new BigUint64Array(count),
    scanlines: new Uint16Array(count),
    dots: new Uint16Array(count),
    rendering: new Uint8Array(count),
    addrs: Uint16Array.from(list, ([, addr]) => addr),
    data: Uint8Array.from(list, ([, , data]) => data),
    kinds: Uint8Array.from(list, ([kind]) => kind),
    romOffsets: new Uint32Array(count).fill(NOT_ROM),
  };
}

/** A read of `addr` by the CPU, between two cycles elsewhere, as an `LDA abs` makes it. */
function cpuRead(addr: number, bit: number): Cycle[] {
  return [
    [AccessKind.OpcodeFetch, 0x8000, 0xad],
    [AccessKind.Read, addr, 0x40 | bit],
  ];
}

const STROBE: readonly Cycle[] = [
  [AccessKind.Write, 0x4016, 1],
  [AccessKind.Write, 0x4016, 0],
];

describe("controllerFrame", () => {
  it("counts each read since the strobe as the next button", () => {
    const frame = controllerFrame(
      cycles([...STROBE, ...cpuRead(0x4016, 1), ...cpuRead(0x4017, 0), ...cpuRead(0x4016, 0)]),
    );
    expect(frame.strobes).toEqual([0, 1]);
    expect(frame.ports[0].reads).toEqual([
      { index: 3, strobe: 1, bit: 1, intended: 0, reported: 0 },
      { index: 7, strobe: 1, bit: 0, intended: 1, reported: 1 },
    ]);
    expect(frame.ports[1].reads).toEqual([
      { index: 5, strobe: 1, bit: 0, intended: 0, reported: 0 },
    ]);
  });

  it("keeps reporting A while the strobe is high", () => {
    const frame = controllerFrame(
      cycles([[AccessKind.Write, 0x4016, 1], ...cpuRead(0x4016, 1), ...cpuRead(0x4016, 1)]),
    );
    expect(frame.ports[0].reads.map((read) => [read.intended, read.reported])).toEqual([
      [0, 0],
      [0, 0],
    ]);
  });

  it("goes past the eight buttons", () => {
    const reads = Array.from({ length: 10 }, () => cpuRead(0x4016, 1)).flat();
    const frame = controllerFrame(cycles([...STROBE, ...reads]));
    expect(frame.ports[0].reads.map((read) => read.reported)).toEqual([
      0, 1, 2, 3, 4, 5, 6, 7, 8, 9,
    ]);
  });

  it("does not know which button a read before the frame's first strobe reports", () => {
    const frame = controllerFrame(cycles(cpuRead(0x4016, 0)));
    expect(frame.ports[0].reads).toEqual([
      { index: 1, strobe: undefined, bit: 0, intended: undefined, reported: undefined },
    ]);
  });

  it("shifts once for a read repeated on the next cycle", () => {
    const frame = controllerFrame(
      cycles([
        ...STROBE,
        [AccessKind.DmcHalted, 0x4016, 0x41],
        [AccessKind.Read, 0x4016, 0x41],
        ...cpuRead(0x4016, 0),
      ]),
    );
    expect(frame.ports[0].reads.map((read) => [read.intended, read.reported])).toEqual([
      [0, 0],
      [1, 1],
    ]);
    expect(frame.ports[0].lost).toEqual([]);
  });

  it("finds the button lost when sample DMA splits a read", () => {
    const frame = controllerFrame(
      cycles([
        ...STROBE,
        [AccessKind.DmcHalted, 0x4016, 0x41],
        [AccessKind.DmcHalted, 0x4016, 0x41],
        [AccessKind.DmcRead, 0xc000, 0x00],
        [AccessKind.Read, 0x4016, 0x40],
      ]),
    );
    expect(frame.ports[0].lost).toEqual([2]);
    expect(frame.ports[0].reads).toEqual([
      { index: 5, strobe: 1, bit: 0, intended: 0, reported: 1 },
    ]);
  });

  it("leaves the APU's frame counter at $4017 alone", () => {
    const frame = controllerFrame(cycles([[AccessKind.Write, 0x4017, 0x40]]));
    expect(frame.strobes).toEqual([]);
  });
});

describe("polls", () => {
  it("splits the reads by the strobe before them", () => {
    const frame = controllerFrame(
      cycles([
        ...STROBE,
        ...cpuRead(0x4016, 1),
        ...cpuRead(0x4016, 0),
        ...STROBE,
        ...cpuRead(0x4016, 1),
      ]),
    );
    expect(polls(frame.ports[0].reads).map((group) => group.map((read) => read.intended))).toEqual([
      [0, 1],
      [0],
    ]);
  });
});

describe("reportedBit", () => {
  it("reports each held button, then ones", () => {
    const held = Button.A | Button.Start;
    expect([0, 1, 2, 3, 8].map((position) => reportedBit(held, position))).toEqual([1, 0, 0, 1, 1]);
  });
});

describe("controllerFrame against the console", () => {
  let wasm: EmulatorModule;

  beforeAll(async () => {
    wasm = await loadTestModule();
  });

  /** Runs `padsProgram` with buttons held on both ports and replays its third frame. */
  function replayed(samples: boolean) {
    const emulator = wasm.start(nromImage(padsProgram({ samples })));
    const held = [Button.A | Button.Start | Button.Left, Button.B | Button.Down] as const;
    emulator.setButtons(ControllerPort.One, held[0]);
    emulator.setButtons(ControllerPort.Two, held[1]);
    for (let frame = 0; frame < 3; frame++) {
      emulator.runFrame();
    }
    const snapshot = emulator.snapshot();
    emulator.free();
    return { held, snapshot, frame: controllerFrame(snapshot.events) };
  }

  for (const samples of [false, true]) {
    it(`predicts every bit the program read ${samples ? "with" : "without"} sample DMA`, () => {
      const { held, snapshot, frame } = replayed(samples);
      expect(snapshot.buttons).toEqual(held);
      for (const [port, activity] of frame.ports.entries()) {
        expect(activity.reads.length).toBeGreaterThan(100);
        for (const read of activity.reads) {
          if (read.reported !== undefined) {
            expect(read.bit, `read at event ${String(read.index)}`).toBe(
              reportedBit(held[port] ?? 0, read.reported),
            );
          }
        }
      }
      const corrupted = frame.ports.flatMap((activity) =>
        activity.reads.filter((read) => read.intended !== read.reported),
      );
      const lost = frame.ports.flatMap((activity) => activity.lost);
      if (samples) {
        expect(corrupted.length).toBeGreaterThan(0);
        expect(lost.length).toBeGreaterThan(0);
      } else {
        expect(corrupted).toEqual([]);
        expect(lost).toEqual([]);
      }
    });
  }
});
