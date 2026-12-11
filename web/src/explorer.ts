/**
 * The home page's console: one just switched on, with an empty
 * cartridge plugged in, that never runs. Its chips hold their power-on
 * state and no byte has crossed a bus, so the Hardware panel can show the
 * board and every part of it with nothing flowing through them.
 *
 * NESdev: <https://www.nesdev.org/wiki/INES>, <https://www.nesdev.org/wiki/NROM>
 */

import type { Cartridge, EmulatorModule, FrameSnapshot } from "./emulator";
import { frameTraffic, type FrameTraffic } from "./trace/traffic";

/** A console as the explorer shows it: its first frame, empty, and its cartridge. */
export interface Exhibit {
  readonly snapshot: FrameSnapshot;
  readonly traffic: FrameTraffic;
  readonly cartridge: Cartridge;
}

const PRG_BANK = 0x4000;
const CHR_BANK = 0x2000;

/**
 * An iNES image of the simplest cartridge: an NROM board with 16 KiB of
 * program ROM and 8 KiB of character ROM, every byte zero.
 */
export function blankCartridge(): Uint8Array<ArrayBuffer> {
  const header = [0x4e, 0x45, 0x53, 0x1a, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  const image = new Uint8Array(header.length + PRG_BANK + CHR_BANK);
  image.set(header);
  return image;
}

/** Switches a console on with {@link blankCartridge} plugged in, and looks at it before it runs. */
export function switchedOn(module: EmulatorModule): Exhibit {
  const emulator = module.start(blankCartridge());
  try {
    const snapshot = emulator.snapshot();
    return {
      snapshot,
      traffic: frameTraffic(snapshot.events, snapshot.video),
      cartridge: emulator.cartridge(),
    };
  } finally {
    emulator.free();
  }
}
