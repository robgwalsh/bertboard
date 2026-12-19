import init, {
  ControllerPort,
  Emulator as Core,
  PixelSource,
  ntscPalette,
  opcodeTable,
  romMapper,
  supportedBoards,
  version,
  type ApuState as CoreApuState,
  type ChipState as CoreChipState,
  type EnvelopeState as CoreEnvelopeState,
  type InitInput,
  type LengthState as CoreLengthState,
  type MapperState as CoreMapperState,
  type PpuState as CorePpuState,
  type PulseState as CorePulseState,
  type PixelOrigin as CorePixelOrigin,
  type SpriteOrigin as CoreSpriteOrigin,
  type TileOrigin as CoreTileOrigin,
} from "../pkg/nes_wasm.js";
import type {
  ApuState,
  ChipState,
  EnvelopeState,
  LengthState,
  MapperState,
  NametablePage,
  Opcode,
  PpuState,
  PulseState,
} from "./chip-state";
import { mirroringOf } from "./chip-state";
import type { EventColumns, Place, SourcePlaces, StepColumns } from "./trace/events";
import type { VideoTraffic } from "./trace/traffic";

export { ControllerPort };

/** Width of the picture in pixels. */
export const PICTURE_WIDTH = 256;
/** Height of the picture in pixels. */
export const PICTURE_HEIGHT = 240;

/** A pixel of the picture: column 0–255, row 0–239. */
export interface Pixel {
  readonly x: number;
  readonly y: number;
}

/** One frame as the views see it. It is a copy, so it stays valid as the emulator runs on. */
export interface FrameSnapshot {
  /** How many pictures the PPU had finished. */
  readonly frame: number;
  /** The last finished picture, as RGBA. */
  readonly picture: Uint8ClampedArray<ArrayBuffer>;
  /** Every bus cycle of the frame so far, from the start of vertical blank. */
  readonly events: EventColumns;
  /** The registers at each instruction of the frame so far. */
  readonly steps: StepColumns;
  /** The bytes that crossed the PPU's own address bus in the frame so far. */
  readonly video: VideoTraffic;
  /** Where the cartridge's bank windows pointed when the snapshot was taken. */
  readonly banks: BankWindows;
  /** The buttons held on the controllers in ports 1 and 2 when the snapshot was taken. */
  readonly buttons: readonly [number, number];
  /** Everything inside the chips when the snapshot was taken. */
  readonly chips: ChipState;
}

/** A board the core runs. */
export interface SupportedBoard {
  readonly mapper: number;
  /** The board's name, unique among the supported boards, as {@link Cartridge.board} gives it. */
  readonly board: string;
  readonly bankingChip: string | undefined;
}

/** What the cartridge plugged in is. */
export interface Cartridge {
  /** The iNES mapper number. */
  readonly mapper: number;
  /** The board family, such as `NROM` or `TxROM`. */
  readonly board: string;
  /** The part that switches banks, such as `MMC3`; undefined on boards that switch nothing. */
  readonly bankingChip: string | undefined;
  readonly prgRomLength: number;
  /** Bytes of character memory: the ROM, then the RAM. */
  readonly chrLength: number;
  /** Bytes of that which are RAM: all of it, none, or (on TQROM) 8 KiB after the ROM. */
  readonly chrRamLength: number;
  /** Whether all of character memory is RAM. */
  readonly chrIsRam: boolean;
  /** Bytes of RAM at `$6000`. */
  readonly prgRamLength: number;
  /** Whether a battery keeps that RAM, so games save in it. */
  readonly battery: boolean;
}

/**
 * Where the cartridge's windows point: offsets into program ROM of each
 * 8 KiB window of `$8000`–`$FFFF`, and into character memory of each 1 KiB
 * window of the pattern tables.
 */
export interface BankWindows {
  readonly prg: readonly number[];
  readonly chr: readonly number[];
}

/** A source file named in the program's debug information. */
export interface SourceFile {
  readonly name: string;
  /** Its size in bytes when it was assembled. */
  readonly size: number;
  /** Whether any program line comes from it (false for binary includes). */
  readonly hasLines: boolean;
}

/** A line of source: an index into the program's source files, and a line number from 1. */
export interface SourceLocation {
  readonly file: number;
  readonly line: number;
}

/** Which layer gave a pixel its colour; `rendering-off` when the PPU was not drawing. */
export type PixelLayer = "background" | "sprite" | "backdrop" | "rendering-off";

/** The background tile under a pixel, as the PPU fetched it. */
export interface TileOrigin {
  readonly nametableAddress: number;
  readonly tile: number;
  readonly attributeAddress: number;
  readonly attribute: number;
  /** The background palette the attribute byte chose, 0–3. */
  readonly palette: number;
  /** The tile's first pattern byte. */
  readonly patternAddress: number;
  /** 8 bytes of bitplane 0, then 8 of bitplane 1, as mapped when the pixel was drawn. */
  readonly pattern: readonly number[];
  readonly row: number;
  readonly column: number;
  /** The pixel's colour within the palette, 0–3; 0 is transparent. */
  readonly colour: number;
}

/** The frontmost opaque sprite pixel at a pixel. */
export interface SpriteOrigin {
  /** The sprite's number in OAM, 0–63. */
  readonly index: number;
  /** Its OAM entry: Y, tile, attributes, X. */
  readonly entry: readonly number[];
  /** The first pattern byte of the 8×8 tile drawn there. */
  readonly patternAddress: number;
  readonly pattern: readonly number[];
  /** Row and column in the pattern, after any flip. */
  readonly row: number;
  readonly column: number;
  /** The sprite palette, 0–3. */
  readonly palette: number;
  /** The pixel's colour within the palette, 1–3. */
  readonly colour: number;
  readonly behindBackground: boolean;
}

/** What decided one pixel's colour. */
export interface PixelOrigin {
  readonly x: number;
  readonly y: number;
  readonly source: PixelLayer;
  /** The background tile there, unless the background was hidden there. */
  readonly background: TileOrigin | undefined;
  /** The frontmost opaque sprite pixel there, whether or not it won. */
  readonly sprite: SpriteOrigin | undefined;
  /** The palette RAM address the colour came from, `$3F00`–`$3F1F`. */
  readonly paletteAddress: number;
  /** The colour index drawn. */
  readonly colour: number;
  /** Palette RAM when the pixel was drawn: 32 colour indices. */
  readonly palette: readonly number[];
}

const LAYERS: Readonly<Record<PixelSource, PixelLayer>> = {
  [PixelSource.Background]: "background",
  [PixelSource.Sprite]: "sprite",
  [PixelSource.Backdrop]: "backdrop",
  [PixelSource.RenderingOff]: "rendering-off",
};

/** Copies a tile origin out of wasm memory, and frees it there. */
function takeTile(core: CoreTileOrigin): TileOrigin {
  const tile = {
    nametableAddress: core.nametableAddress,
    tile: core.tile,
    attributeAddress: core.attributeAddress,
    attribute: core.attribute,
    palette: core.palette,
    patternAddress: core.patternAddress,
    pattern: Array.from(core.pattern),
    row: core.row,
    column: core.column,
    colour: core.colour,
  };
  core.free();
  return tile;
}

/** Copies a sprite origin out of wasm memory, and frees it there. */
function takeSprite(core: CoreSpriteOrigin): SpriteOrigin {
  const sprite = {
    index: core.index,
    entry: Array.from(core.entry),
    patternAddress: core.patternAddress,
    pattern: Array.from(core.pattern),
    row: core.row,
    column: core.column,
    palette: core.palette,
    colour: core.colour,
    behindBackground: core.behindBackground,
  };
  core.free();
  return sprite;
}

/** Copies a pixel origin, and each part of it, out of wasm memory, freeing them there. */
function takeOrigin(core: CorePixelOrigin): PixelOrigin {
  const background = core.background;
  const sprite = core.sprite;
  const origin = {
    x: core.x,
    y: core.y,
    source: LAYERS[core.source],
    background: background === undefined ? undefined : takeTile(background),
    sprite: sprite === undefined ? undefined : takeSprite(sprite),
    paletteAddress: core.paletteAddress,
    colour: core.colour,
    palette: Array.from(core.palette),
  };
  core.free();
  return origin;
}

/** Reads what it needs from a wasm object, then frees it there. */
function take<T extends { free(): void }, R>(object: T, read: (object: T) => R): R {
  try {
    return read(object);
  } finally {
    object.free();
  }
}

const PAGES: ReadonlySet<string> = new Set<NametablePage>([
  "ciram-a",
  "ciram-b",
  "cart-a",
  "cart-b",
]);

function isPage(name: string): name is NametablePage {
  return PAGES.has(name);
}

function takeEnvelope(core: CoreEnvelopeState): EnvelopeState {
  return take(core, (envelope) => ({
    constant: envelope.constant,
    looping: envelope.looping,
    parameter: envelope.parameter,
    decay: envelope.decay,
  }));
}

function takeLength(core: CoreLengthState): LengthState {
  return take(core, (length) => ({
    enabled: length.enabled,
    halted: length.halted,
    count: length.count,
  }));
}

function takePulse(core: CorePulseState): PulseState {
  return take(core, (pulse) => ({
    duty: pulse.duty,
    timerPeriod: pulse.timerPeriod,
    envelope: takeEnvelope(pulse.envelope),
    length: takeLength(pulse.length),
    sweep: take(pulse.sweep, (sweep) => ({
      enabled: sweep.enabled,
      period: sweep.period,
      negate: sweep.negate,
      shift: sweep.shift,
    })),
    output: pulse.output,
  }));
}

function takeApu(core: CoreApuState): ApuState {
  return take(core, (apu) => ({
    pulse: apu.pulse.map(takePulse),
    triangle: take(apu.triangle, (triangle) => ({
      timerPeriod: triangle.timerPeriod,
      length: takeLength(triangle.length),
      control: triangle.control,
      linearReload: triangle.linearReload,
      linearCounter: triangle.linearCounter,
      output: triangle.output,
    })),
    noise: take(apu.noise, (noise) => ({
      timerPeriod: noise.timerPeriod,
      short: noise.short,
      shift: noise.shift,
      envelope: takeEnvelope(noise.envelope),
      length: takeLength(noise.length),
      output: noise.output,
    })),
    dmc: take(apu.dmc, (dmc) => ({
      irqEnabled: dmc.irqEnabled,
      looping: dmc.looping,
      timerPeriod: dmc.timerPeriod,
      level: dmc.level,
      sampleAddress: dmc.sampleAddress,
      sampleLength: dmc.sampleLength,
      address: dmc.address,
      remaining: dmc.remaining,
      bufferFull: dmc.bufferFull,
      irq: dmc.irq,
    })),
    frameCounter: take(apu.frameCounter, (counter) => ({
      fiveStep: counter.fiveStep,
      irqInhibit: counter.irqInhibit,
      irq: counter.irq,
      cycle: counter.cycle,
    })),
  }));
}

function takePpu(core: CorePpuState): PpuState {
  return take(core, (ppu) => ({
    control: ppu.control,
    mask: ppu.mask,
    status: ppu.status,
    oamAddress: ppu.oamAddress,
    v: ppu.v,
    t: ppu.t,
    fineX: ppu.fineX,
    secondWrite: ppu.secondWrite,
    readBuffer: ppu.readBuffer,
    scanline: ppu.scanline,
    dot: ppu.dot,
    oddFrame: ppu.oddFrame,
    oam: ppu.oam,
    palette: ppu.palette,
    lineSprites: ppu.lineSprites,
  }));
}

function takeMapper(core: CoreMapperState): MapperState {
  return take(core, (mapper) => {
    const names = mapper.names;
    const values = mapper.values;
    const pages = mapper.pages.map((page) => {
      if (!isPage(page)) {
        throw new Error(`The core reported an unknown nametable page, ${page}.`);
      }
      return page;
    });
    return {
      pages,
      mirroring: mirroringOf(pages),
      irq: mapper.irq,
      registers: names.map((name, index) => ({ name, value: values[index] ?? 0 })),
    };
  });
}

/** Copies the chips' state out of wasm memory, freeing each part there. */
function takeChips(core: CoreChipState): ChipState {
  return take(core, (state) => {
    const [nmi = 0, reset = 0, irq = 0] = state.vectors;
    return {
      cpu: take(state.cpu, (cpu) => ({
        a: cpu.a,
        x: cpu.x,
        y: cpu.y,
        s: cpu.s,
        p: cpu.p,
        pc: cpu.pc,
        nmiPending: cpu.nmiPending,
        interruptDue: cpu.interruptDue,
        spriteDmaPage: cpu.spriteDmaPage,
      })),
      ppu: takePpu(state.ppu),
      apu: takeApu(state.apu),
      mapper: takeMapper(state.mapper),
      pads: state.pads.map((core) =>
        take(core, (pad) => ({ shift: pad.shift, strobe: pad.strobe })),
      ),
      ram: state.ram,
      nametables: state.nametables,
      patterns: state.patterns,
      picturePatterns: state.picture_patterns,
      spritePatterns: state.sprite_patterns,
      vectors: { nmi, reset, irq },
    };
  });
}

/** A colour as red, green and blue, 0–255. */
export type Rgb = readonly [number, number, number];

type ArrayConstructor<T> = new (buffer: ArrayBuffer, offset: number, length: number) => T;

/**
 * The emulator core compiled to WebAssembly. Load it once with
 * {@link EmulatorModule.load}, then start a console for each ROM.
 */
export class EmulatorModule {
  readonly #memory: WebAssembly.Memory;
  /** The core's version, from the Rust workspace manifest. */
  readonly version: string;
  /** The colour of each of the 64 colour indices, as pictures are drawn. */
  readonly palette: readonly Rgb[];
  /** Every opcode, decoded as the CPU decodes it, in opcode order. */
  readonly opcodes: readonly Opcode[];
  /** Every board the core runs, by mapper number. */
  readonly boards: readonly SupportedBoard[];

  private constructor(memory: WebAssembly.Memory) {
    this.#memory = memory;
    this.version = version();
    this.opcodes = opcodeTable().map((core) =>
      take(core, (opcode) => ({
        mnemonic: opcode.mnemonic,
        mode: opcode.mode,
        official: opcode.official,
      })),
    );
    this.boards = supportedBoards().map((core) =>
      take(core, (board) => ({
        mapper: board.mapper,
        board: board.board,
        bankingChip: board.bankingChip,
      })),
    );
    const bytes = ntscPalette();
    this.palette = Array.from({ length: bytes.length / 3 }, (_, index): Rgb => [
      bytes[index * 3] ?? 0,
      bytes[index * 3 + 1] ?? 0,
      bytes[index * 3 + 2] ?? 0,
    ]);
  }

  /**
   * Instantiates the module. In the browser it is fetched next to the bundle;
   * pass `source` (its bytes) to load it without fetching, as tests do.
   */
  static async load(source?: InitInput): Promise<EmulatorModule> {
    const output = await (source === undefined ? init() : init({ module_or_path: source }));
    return new EmulatorModule(output.memory);
  }

  /** The iNES mapper number in `rom`'s header, or undefined if it is not an iNES image. */
  mapperOf(rom: Uint8Array): number | undefined {
    return romMapper(rom);
  }

  /**
   * Switches on a console with the iNES image `rom` plugged in.
   *
   * @throws Error if `rom` is not an iNES image or needs an unsupported mapper
   */
  start(rom: Uint8Array): Emulator {
    return new Emulator(new Core(rom), this.#memory);
  }
}

/** A running console. Call {@link Emulator.free} when done with it. */
export class Emulator {
  readonly #core: Core;
  readonly #memory: WebAssembly.Memory;

  /** @internal Use {@link EmulatorModule.start}. */
  constructor(core: Core, memory: WebAssembly.Memory) {
    this.#core = core;
    this.#memory = memory;
  }

  /**
   * Runs to the end of the current frame.
   *
   * @throws Error if the CPU jams on one of the opcodes that lock it up
   */
  runFrame(): void {
    this.#core.runFrame();
  }

  /**
   * Runs one instruction.
   *
   * @throws Error if the CPU jams on one of the opcodes that lock it up
   */
  stepInstruction(): void {
    this.#core.stepInstruction();
  }

  /** How many pictures the PPU has finished. */
  frameCount(): number {
    return Number(this.#core.frameCount());
  }

  /** Starts making sound at `rate` samples a second, or stops with 0. */
  setSampleRate(rate: number): void {
    this.#core.setSampleRate(rate);
  }

  /** Makes `scale` times as many samples a second, within 2% either way. */
  setAudioRateScale(scale: number): void {
    this.#core.setAudioRateScale(scale);
  }

  /** Takes the sound made since the last call: samples centred on 0. */
  takeAudio(): Float32Array<ArrayBuffer> {
    const core = this.#core;
    const samples = this.#copy(Float32Array, core.audioSamplesPtr(), core.audioSampleCount(), 0);
    core.clearAudio();
    return samples;
  }

  /** Sets the buttons held on a controller, as a bitmask of `Button`s. */
  setButtons(port: ControllerPort, buttons: number): void {
    this.#core.setButtons(port, buttons);
  }

  /** Copies out the current frame: the picture, its bus events and its instructions. */
  snapshot(): FrameSnapshot {
    const core = this.#core;
    const eventCount = core.eventCount();
    const oldest = core.eventOldest();
    const event = <T extends Copyable<T>>(type: ArrayConstructor<T>, ptr: number): T =>
      this.#copy(type, ptr, eventCount, oldest);
    const stepCount = core.stepCount();
    const step = <T extends Copyable<T>>(type: ArrayConstructor<T>, ptr: number): T =>
      this.#copy(type, ptr, stepCount, 0);
    return {
      frame: Number(core.frameCount()),
      picture: this.#copy(
        Uint8ClampedArray,
        core.picturePtr(),
        PICTURE_WIDTH * PICTURE_HEIGHT * 4,
        0,
      ),
      events: {
        count: eventCount,
        cycles: event(BigUint64Array, core.eventCyclesPtr()),
        scanlines: event(Uint16Array, core.eventScanlinesPtr()),
        dots: event(Uint16Array, core.eventDotsPtr()),
        rendering: event(Uint8Array, core.eventRenderingPtr()),
        addrs: event(Uint16Array, core.eventAddrsPtr()),
        data: event(Uint8Array, core.eventDataPtr()),
        kinds: event(Uint8Array, core.eventKindsPtr()),
        romOffsets: event(Uint32Array, core.eventRomOffsetsPtr()),
      },
      steps: {
        count: stepCount,
        cycles: step(BigUint64Array, core.stepCyclesPtr()),
        pcs: step(Uint16Array, core.stepPcsPtr()),
        a: step(Uint8Array, core.stepAPtr()),
        x: step(Uint8Array, core.stepXPtr()),
        y: step(Uint8Array, core.stepYPtr()),
        s: step(Uint8Array, core.stepSPtr()),
        p: step(Uint8Array, core.stepPPtr()),
      },
      video: {
        patternReads: core.videoPatternReads(),
        nametableReads: core.videoNametableReads(),
        attributeReads: core.videoAttributeReads(),
        writes: core.videoWrites(),
      },
      banks: { prg: Array.from(core.prgWindows()), chr: Array.from(core.chrWindows()) },
      buttons: [core.heldButtons(ControllerPort.One), core.heldButtons(ControllerPort.Two)],
      chips: takeChips(core.chipState()),
    };
  }

  /**
   * Everything inside the chips as the instruction that made the recorded
   * bus cycle `cycle` finished. The recording runs again on a copy of the
   * console, so this changes nothing.
   *
   * @throws Error if `cycle` is not in the current recording, or the copy jams
   */
  chipStateAt(cycle: bigint): ChipState {
    return takeChips(this.#core.chipStateAt(cycle));
  }

  /** What the cartridge plugged in is. */
  cartridge(): Cartridge {
    const info = this.#core.cartridge();
    const copy = {
      mapper: info.mapper,
      board: info.board,
      bankingChip: info.bankingChip,
      prgRomLength: info.prgRomLength,
      chrLength: info.chrLength,
      chrRamLength: info.chrRamLength,
      chrIsRam: info.chrRamLength === info.chrLength,
      prgRamLength: info.prgRamLength,
      battery: info.battery,
    };
    info.free();
    return copy;
  }

  /** Presses the console's reset button: the program starts again, keeping RAM and the cartridge's state. */
  reset(): void {
    this.#core.reset();
  }

  /** The whole console as bytes: a save state, without the cartridge's ROM. */
  saveState(): Uint8Array {
    return this.#core.saveState();
  }

  /**
   * Brings back a state from {@link saveState}. The recording starts afresh
   * from there, so the next snapshot has no events until the console runs.
   *
   * @throws Error if `state` is not a save state of this game and version; the console is left as it was
   */
  loadState(state: Uint8Array): void {
    this.#core.loadState(state);
  }

  /**
   * What decided the colour of the pixel at (`x`, `y`) in the frame that
   * follows `before`, a state saved as that frame began; undefined if the
   * pixel was not drawn. The frame runs again on a copy of the console.
   *
   * @throws Error if `before` is not a state of this game, or the CPU jams
   */
  explainPixel(before: Uint8Array, x: number, y: number): PixelOrigin | undefined {
    const origin = this.#core.explainPixel(before, x, y);
    return origin === undefined ? undefined : takeOrigin(origin);
  }

  /** The instruction that last wrote the byte at `addr` of the PPU's memory through `$2007`. */
  vramWriter(addr: number): Place | undefined {
    const writer = this.#core.vramWriter(addr);
    if (writer === undefined) {
      return undefined;
    }
    const place = { addr: writer.addr, romOffset: writer.romOffset };
    writer.free();
    return place;
  }

  /** A copy of the cartridge's battery-backed RAM, where games save; undefined without a battery. */
  saveRam(): Uint8Array | undefined {
    return this.#core.saveRam();
  }

  /**
   * Puts RAM saved from an earlier run back in the cartridge, before the game runs.
   *
   * @throws Error if the cartridge has no battery, or `data` is not the size of its RAM
   */
  loadSaveRam(data: Uint8Array): void {
    this.#core.loadSaveRam(data);
  }

  /** Writes to the cartridge's RAM since power-on: when it changes, there is something to save. */
  saveRamWrites(): bigint {
    return this.#core.saveRamWrites();
  }

  /**
   * Loads ld65 debug information (`--dbgfile`) for the running program.
   *
   * @throws Error if `text` is not ld65 debug information
   */
  loadDebugInfo(text: string): void {
    this.#core.loadDebugInfo(text);
  }

  /** The source files the debug information names; empty without any. */
  sourceFiles(): SourceFile[] {
    return this.#core.sourceFiles().map((file) => {
      const copy = { name: file.name, size: file.size, hasLines: file.hasLines };
      file.free();
      return copy;
    });
  }

  /** The source line that produced the byte at `place`. */
  locate(place: Place): SourceLocation | undefined {
    const location = this.#core.locate(place.addr, place.romOffset);
    if (location === undefined) {
      return undefined;
    }
    const copy = { file: location.file, line: location.line };
    location.free();
    return copy;
  }

  /** Where the bytes the source line at `location` produced live. */
  placesOf(location: SourceLocation): SourcePlaces {
    const places = this.#core.placesOf(location.file, location.line);
    const copy = {
      romOffsets: Array.from(places.romOffsets),
      addresses: Array.from(places.addresses),
    };
    places.free();
    return copy;
  }

  /** A name for the byte at `place`: its I/O register, or the program's label, as in `nmi+17`. */
  placeName(place: Place): string | undefined {
    return this.#core.placeName(place.addr, place.romOffset);
  }

  /** Releases the console's memory. It cannot be used afterwards. */
  free(): void {
    this.#core.free();
  }

  /**
   * Copies `count` elements starting at `ptr`, rotated so that slot `oldest`
   * comes first. Views of wasm memory are only valid until it next runs.
   */
  #copy<T extends Copyable<T>>(
    type: ArrayConstructor<T>,
    ptr: number,
    count: number,
    oldest: number,
  ): T {
    const view = new type(this.#memory.buffer, ptr, count);
    const copy = view.slice();
    if (oldest !== 0) {
      copy.set(view.subarray(oldest), 0);
      copy.set(view.subarray(0, oldest), count - oldest);
    }
    return copy;
  }
}

/** The typed-array methods {@link Emulator} copies with. */
interface Copyable<T> {
  slice(): T;
  subarray(begin: number, end?: number): T;
  set(array: T, offset: number): void;
}
