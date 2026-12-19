/**
 * What is inside the chips at one moment, as the Hardware panel's chip views
 * read it: plain copies of the core's `inspect` views, made by
 * `Emulator.chipState` and `Emulator.chipStateAt`.
 */

/** The CPU's registers and interrupt logic. */
export interface CpuState {
  readonly a: number;
  readonly x: number;
  readonly y: number;
  readonly s: number;
  /** The status flags, as `PHP` pushes them without B. */
  readonly p: number;
  readonly pc: number;
  /** An NMI edge was seen and has not been serviced yet. */
  readonly nmiPending: boolean;
  /** An interrupt will be taken after the instruction in progress. */
  readonly interruptDue: boolean;
  /** The page a `$4014` write asked sprite DMA to copy, before it starts. */
  readonly spriteDmaPage: number | undefined;
}

/** The PPU's registers, scroll and memories. */
export interface PpuState {
  /** PPUCTRL, `$2000`, as last written. */
  readonly control: number;
  /** PPUMASK, `$2001`, as last written. */
  readonly mask: number;
  /** PPUSTATUS's three flags, `$2002` bits 5–7. */
  readonly status: number;
  /** OAMADDR, `$2003`. */
  readonly oamAddress: number;
  /** `v`: the current VRAM address, which is the scroll while rendering. */
  readonly v: number;
  /** `t`: the scroll the CPU last wrote. */
  readonly t: number;
  /** `x`: the fine horizontal scroll, 0–7. */
  readonly fineX: number;
  /** `w`: whether the next `$2005`/`$2006` write is the second of a pair. */
  readonly secondWrite: boolean;
  /** The byte a `$2007` read returns next. */
  readonly readBuffer: number;
  readonly scanline: number;
  /** The dot just drawn, 0–340. */
  readonly dot: number;
  readonly oddFrame: boolean;
  /** 64 sprites of Y, tile, attributes and X. */
  readonly oam: Uint8Array;
  /** 8 palettes of 4 colour indices: background, then sprites. */
  readonly palette: Uint8Array;
  /** The OAM numbers of the sprites being drawn on this line. */
  readonly lineSprites: Uint8Array;
}

/** A volume envelope: a constant volume, or a decay from 15. */
export interface EnvelopeState {
  readonly constant: boolean;
  readonly looping: boolean;
  /** The constant volume, or the decay's period less one. */
  readonly parameter: number;
  /** The decay level, 15 down to 0. */
  readonly decay: number;
}

/** A length counter, which silences its channel when it runs out. */
export interface LengthState {
  /** The channel's bit in `$4015`. */
  readonly enabled: boolean;
  readonly halted: boolean;
  /** Half frames left. */
  readonly count: number;
}

/** A pulse channel's sweep unit. */
export interface SweepState {
  readonly enabled: boolean;
  /** Half frames between bends, less one. */
  readonly period: number;
  /** Whether it bends the pitch up. */
  readonly negate: boolean;
  readonly shift: number;
}

/** A pulse (square wave) channel. */
export interface PulseState {
  /** 0 is 12.5%, 1 is 25%, 2 is 50%, 3 is 75%. */
  readonly duty: number;
  /** The wave steps every `timerPeriod + 1` APU cycles, eight steps a wave. */
  readonly timerPeriod: number;
  readonly envelope: EnvelopeState;
  readonly length: LengthState;
  readonly sweep: SweepState;
  /** The level put out now, 0–15. */
  readonly output: number;
}

/** The triangle channel. */
export interface TriangleState {
  /** The wave steps every `timerPeriod + 1` CPU cycles, 32 steps a wave. */
  readonly timerPeriod: number;
  readonly length: LengthState;
  readonly control: boolean;
  readonly linearReload: number;
  readonly linearCounter: number;
  readonly output: number;
}

/** The noise channel. */
export interface NoiseState {
  /** The shift register clocks every `timerPeriod + 1` APU cycles. */
  readonly timerPeriod: number;
  /** A 93-step metallic loop instead of hiss. */
  readonly short: boolean;
  /** The 15-bit linear feedback shift register. */
  readonly shift: number;
  readonly envelope: EnvelopeState;
  readonly length: LengthState;
  readonly output: number;
}

/** The delta modulation channel. */
export interface DmcState {
  readonly irqEnabled: boolean;
  readonly looping: boolean;
  /** The output steps every `timerPeriod + 1` APU cycles. */
  readonly timerPeriod: number;
  /** The output level, 0–127. */
  readonly level: number;
  readonly sampleAddress: number;
  /** In bytes. */
  readonly sampleLength: number;
  /** The next byte to fetch. */
  readonly address: number;
  /** Bytes still to fetch. */
  readonly remaining: number;
  readonly bufferFull: boolean;
  readonly irq: boolean;
}

/** The frame counter, the APU's slow clock. */
export interface FrameCounterState {
  readonly fiveStep: boolean;
  readonly irqInhibit: boolean;
  readonly irq: boolean;
  /** CPU cycles since the sequence restarted. */
  readonly cycle: number;
}

/** The APU's channels and frame counter. */
export interface ApuState {
  readonly pulse: readonly PulseState[];
  readonly triangle: TriangleState;
  readonly noise: NoiseState;
  readonly dmc: DmcState;
  readonly frameCounter: FrameCounterState;
}

/**
 * A kilobyte of nametable memory: one of the console's two (CIRAM), or one
 * of the two a four-screen cartridge carries.
 */
export type NametablePage = "ciram-a" | "ciram-b" | "cart-a" | "cart-b";

/**
 * How the four nametables share nametable memory, by name; `per-screen`
 * when the board sets each nametable's page in a way that has no name.
 */
export type Mirroring =
  "horizontal" | "vertical" | "four-screen" | "single-lower" | "single-upper" | "per-screen";

const NAMED_MIRRORINGS: readonly (readonly [Exclude<Mirroring, "per-screen">, string])[] = [
  ["horizontal", "ciram-a ciram-a ciram-b ciram-b"],
  ["vertical", "ciram-a ciram-b ciram-a ciram-b"],
  ["four-screen", "ciram-a ciram-b cart-a cart-b"],
  ["single-lower", "ciram-a ciram-a ciram-a ciram-a"],
  ["single-upper", "ciram-b ciram-b ciram-b ciram-b"],
];

/** The name of the arrangement `pages` (the four nametables' pages, in order) makes. */
export function mirroringOf(pages: readonly NametablePage[]): Mirroring {
  const key = pages.join(" ");
  return NAMED_MIRRORINGS.find(([, named]) => named === key)?.[0] ?? "per-screen";
}

/** One register of a cartridge board, by its name on the board's NESdev page. */
export interface MapperRegister {
  readonly name: string;
  readonly value: number;
}

/** The cartridge's banking logic. */
export interface MapperState {
  /** Which kilobyte of nametable memory each of `$2000`, `$2400`, `$2800` and `$2C00` shows. */
  readonly pages: readonly NametablePage[];
  /** The arrangement `pages` makes. */
  readonly mirroring: Mirroring;
  /** Whether the board holds /IRQ low. */
  readonly irq: boolean;
  readonly registers: readonly MapperRegister[];
}

/** A controller's 4021 shift register. */
export interface PadState {
  /** Bit 0 is the next button the port reports. */
  readonly shift: number;
  readonly strobe: boolean;
}

/** Where the CPU goes on each interrupt. */
export interface Vectors {
  readonly nmi: number;
  readonly reset: number;
  readonly irq: number;
}

/** The whole console's insides at one moment. */
export interface ChipState {
  readonly cpu: CpuState;
  readonly ppu: PpuState;
  readonly apu: ApuState;
  readonly mapper: MapperState;
  /** The controllers on ports 1 and 2. */
  readonly pads: readonly PadState[];
  /** The 2 KiB of work RAM. */
  readonly ram: Uint8Array;
  /** The four nametables, `$2000`–`$2FFF`, as mirrored then. */
  readonly nametables: Uint8Array;
  /** The pattern tables, `$0000`–`$1FFF`, as mapped then. */
  readonly patterns: Uint8Array;
  /**
   * The pattern tables as the banks most of the frame's lines up to then
   * were drawn with map them, or as mapped then before any line was drawn.
   * A game can switch banks partway down the frame, for a status bar, so
   * these are the tiles the picture came from where `patterns` can show
   * others.
   */
  readonly picturePatterns: Uint8Array;
  /**
   * Each OAM entry's pattern as the PPU drew it in the frame up to then, 32
   * bytes each in OAM's order: its 16 rows' two bitplanes (low, high), top
   * to bottom before flipping, 8 × 8 sprites leaving the last 8 rows clear.
   * A game can switch banks partway down the frame, so these can differ
   * from `patterns`; rows not drawn are as mapped then.
   */
  readonly spritePatterns: Uint8Array;
  readonly vectors: Vectors;
}

/** One of the 256 opcodes, as the CPU decodes it. */
export interface Opcode {
  readonly mnemonic: string;
  /** The addressing mode as an assembler writes it, such as `zp,X`; empty for implied. */
  readonly mode: string;
  readonly official: boolean;
}
