import type { BankWindows, Cartridge } from "../emulator";
import { NOT_ROM, type EventColumns } from "../trace/events";

/**
 * The bank sizes the Bank Map divides memory into: the smallest any
 * supported board switches, 8 KiB of program ROM and 1 KiB of character
 * memory. Larger banks show as runs of these.
 */
export const PRG_BANK_BYTES = 0x2000;
export const CHR_BANK_BYTES = 0x400;

const PRG_WINDOW_START = 0x8000;

/** One bank of cartridge memory. */
export interface Bank {
  readonly index: number;
  /** Where it shows now: the first address of each window it fills. */
  readonly windows: readonly number[];
}

/** A bank of program ROM, and how often the frame read it. */
export interface PrgBank extends Bank {
  readonly reads: number;
}

/** The cartridge's memory, bank by bank. */
export interface BankMap {
  readonly prg: readonly PrgBank[];
  /** The most reads of any one program bank. */
  readonly busiestPrg: number;
  readonly chr: readonly Bank[];
}

/** The windows that show each bank, given where each window points. */
function windowsByBank(
  banks: number,
  offsets: readonly number[],
  bankBytes: number,
  windowStart: (window: number) => number,
): number[][] {
  const windows = Array.from({ length: banks }, (): number[] => []);
  offsets.forEach((offset, window) => {
    windows[Math.floor(offset / bankBytes)]?.push(windowStart(window));
  });
  return windows;
}

/** Lays out the cartridge's memory with what each window shows, and the frame's reads of each program bank. */
export function bankMap(cartridge: Cartridge, windows: BankWindows, events: EventColumns): BankMap {
  const prgBanks = Math.ceil(cartridge.prgRomLength / PRG_BANK_BYTES);
  const reads = new Array<number>(prgBanks).fill(0);
  for (let i = 0; i < events.count; i++) {
    const offset = events.romOffsets[i] ?? NOT_ROM;
    if (offset !== NOT_ROM) {
      const bank = Math.floor(offset / PRG_BANK_BYTES);
      reads[bank] = (reads[bank] ?? 0) + 1;
    }
  }
  const prgWindows = windowsByBank(
    prgBanks,
    windows.prg,
    PRG_BANK_BYTES,
    (window) => PRG_WINDOW_START + window * PRG_BANK_BYTES,
  );
  const chrWindows = windowsByBank(
    Math.ceil(cartridge.chrLength / CHR_BANK_BYTES),
    windows.chr,
    CHR_BANK_BYTES,
    (window) => window * CHR_BANK_BYTES,
  );
  return {
    prg: prgWindows.map((shown, index) => ({ index, windows: shown, reads: reads[index] ?? 0 })),
    busiestPrg: Math.max(0, ...reads),
    chr: chrWindows.map((shown, index) => ({ index, windows: shown })),
  };
}

/**
 * How brightly to draw a bank read `reads` times, from 0 (not read) to 1
 * (the busiest). Any reading at all shows.
 */
export function heat(reads: number, busiest: number): number {
  return reads === 0 || busiest === 0 ? 0 : 0.2 + (0.8 * reads) / busiest;
}
