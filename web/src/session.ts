import type { AudioOutput } from "./audio/output";
import { rateScale } from "./audio/rate-control";
import { ControllerPort, type Emulator, type EmulatorModule, type FrameSnapshot } from "./emulator";
import { PICTURE_HEIGHT, PICTURE_WIDTH } from "./emulator";
import type {
  Cartridge,
  Pixel,
  PixelOrigin,
  Rgb,
  SourceFile,
  SourceLocation,
  SupportedBoard,
} from "./emulator";
import type { ChipState, Opcode } from "./chip-state";
import type { Place, SourcePlaces } from "./trace/events";
import type { OpenedFile } from "./files";
import { buttonBits, isMetaAction, type Action, type MetaAction } from "./input/actions";
import {
  DEFAULT_BINDINGS,
  DEFAULT_CONTROLLER,
  DEFAULT_KEYBOARD,
  bindControl,
  bindKey,
  parseBindings,
  serializeBindings,
  unbindControls,
  unbindKeys,
  type Bindings,
} from "./input/bindings";
import { withoutOpposites } from "./input/buttons";
import { ActionEdges, padActions, type Control, type PadState } from "./input/gamepad";
import { Keyboard } from "./input/keyboard";
import {
  KEYBOARD,
  NO_DEVICE,
  PLAYERS,
  assignDevices,
  chooseDevice,
  connectedPads,
  keepConnected,
  type PadInfo,
  type Player,
  type Device,
  type Devices,
} from "./input/players";
import { type NamedFile, matchSources, pickProgram, pickSave } from "./loader";
import { type ArchiveEntry, packArchive } from "./project/archive";
import { stem } from "./project/project";
import { StateHistory } from "./history";
import { FramePacer } from "./pacer";
import { faster, slower, type Speed } from "./speed";
import { BatterySave, romKey, type SaveStore } from "./saves";
import { switchedOn, type Exhibit } from "./explorer";
import type { Settings } from "./settings";
import { type StateInfo, type StateStore, statePicture } from "./states";
import { summarize, type FrameSummary } from "./trace/categories";
import { frameTraffic, type FrameTraffic } from "./trace/traffic";

/** What the session needs from the browser, so tests can drive it without one. */
export interface Platform {
  requestFrame(callback: (time: number) => void): number;
  cancelFrame(handle: number): void;
  gamepads(): readonly (PadState | null)[];
  /** Calls `onChange` when a gamepad connects or disconnects, until the returned function is called. */
  watchGamepads(onChange: () => void): () => void;
  /** Opens the sound card. Called once, when the first program is opened. */
  openAudio(): Promise<AudioOutput>;
  /** Where games with a battery keep their saves. */
  readonly saves: SaveStore;
  /** Where each game's saved state is kept. */
  readonly states: StateStore;
  /** Where choices such as the controls are kept between visits. */
  readonly settings: Settings;
}

/** Where the controls are kept in the platform's settings. */
export const BINDINGS_KEY = "nes.controls";

const PORTS: Readonly<Record<Player, ControllerPort>> = {
  1: ControllerPort.One,
  2: ControllerPort.Two,
};

/** The program that is loaded: its ROM and, with debug information, its source. */
export interface Program {
  /** Different for every program loaded, so views can start afresh. */
  readonly id: number;
  /** The ROM's SHA-256, which its saves and states are kept under. */
  readonly key: string;
  readonly romName: string;
  readonly cartridge: Cartridge;
  /** The source files the debug information names; empty without it. */
  readonly files: readonly SourceFile[];
  /** Each source file's lines, by the same index, if it was found. */
  readonly sources: readonly (readonly string[] | undefined)[];
  /** Problems worth telling the user about, such as missing sources. */
  readonly warnings: readonly string[];
}

/** A program built from source, ready to run. */
export interface BuiltProgram {
  readonly romName: string;
  readonly rom: Uint8Array;
  /** ld65's debug file. */
  readonly debugInfo: string;
  /** The source files it was built from, by path. */
  readonly sources: ReadonlyMap<string, string>;
}

/** A file for the user to download. */
export interface ExportedFile {
  readonly name: string;
  readonly bytes: Uint8Array<ArrayBuffer>;
}

/** A file that may be one of a program's sources. */
interface SourceCandidate extends NamedFile {
  text(): Promise<string>;
}

/** The console as a frame began: its state, and the pictures finished by then. */
interface Moment {
  readonly state: Uint8Array;
  readonly frame: number;
}

/** What it takes to start a program, wherever it came from. */
interface ProgramParts {
  readonly romName: string;
  rom(): Promise<Uint8Array>;
  /** Its debug information, if it has some. */
  readonly debug: { readonly name: string; text(): Promise<string> } | undefined;
  /** The files that may be its sources. */
  readonly candidates: readonly SourceCandidate[];
  /** A battery save to start it with, as from a `.sav` file, replacing the one kept. */
  readonly save: { readonly name: string; bytes(): Promise<Uint8Array> } | undefined;
}

export type Status = "empty" | "running" | "paused";

/** What decided a pixel's colour, or why it cannot be told. */
export type Explanation =
  | { readonly kind: "explained"; readonly origin: PixelOrigin }
  | { readonly kind: "unknown"; readonly reason: string };

/** The chips' state at an event, or why it could not be found. */
export type ChipReading =
  | { readonly kind: "read"; readonly chips: ChipState }
  | { readonly kind: "unknown"; readonly reason: string };

export interface SessionState {
  readonly status: Status;
  readonly program: Program | undefined;
  readonly snapshot: FrameSnapshot | undefined;
  readonly summary: FrameSummary | undefined;
  /** Where the snapshot's bytes went, on the CPU's bus and the PPU's. */
  readonly traffic: FrameTraffic | undefined;
  /**
   * The event the user is looking at, by index into the snapshot's events.
   * Set while paused; undefined while running, when views follow the newest.
   */
  readonly selected: number | undefined;
  /** The pixel picked on the screen, which Pixel Provenance explains. */
  readonly pixel: Pixel | undefined;
  /** Frames emulated in the last second. */
  readonly fps: number;
  /** The volume, from 0 to 1. */
  readonly volume: number;
  readonly muted: boolean;
  /** Frames the console can step back, or rewind, through. */
  readonly history: number;
  /** Whether Rewind is held, running the console backwards whatever its speed. */
  readonly rewinding: boolean;
  /** How fast the console runs, and which way, while running. */
  readonly speed: Speed;
  /** The game's saved states, which can be loaded, newest first. */
  readonly savedStates: readonly StateInfo[];
  /** What each key and pad control does. */
  readonly bindings: Bindings;
  /** The gamepads connected. */
  readonly pads: readonly PadInfo[];
  /** The device each player plays with. */
  readonly devices: Devices;
  /**
   * The console the home page shows while nothing is open: switched on and
   * never run. Undefined once a program is open.
   */
  readonly exhibit: Exhibit | undefined;
  readonly error: string | undefined;
  /**
   * When `error` says a ROM needs a board the emulator does not run, the
   * board's iNES mapper number, so the page can say what that board was.
   */
  readonly errorMapper: number | undefined;
}

const INITIAL: SessionState = {
  status: "empty",
  program: undefined,
  snapshot: undefined,
  summary: undefined,
  traffic: undefined,
  selected: undefined,
  pixel: undefined,
  fps: 0,
  volume: 0.5,
  muted: false,
  history: 0,
  rewinding: false,
  speed: 1,
  savedStates: [],
  bindings: DEFAULT_BINDINGS,
  pads: [],
  devices: { 1: KEYBOARD, 2: NO_DEVICE },
  exhibit: undefined,
  error: undefined,
  errorMapper: undefined,
};

const FPS_WINDOW_MS = 1000;
/** How far back rewind reaches: ten seconds, at about 80 KiB a frame. */
export const HISTORY_FRAMES = 600;

/**
 * Runs the emulator for the UI: loads programs, paces frames, feeds input,
 * and publishes each frame as an immutable {@link SessionState}. React reads
 * it with `useSyncExternalStore(session.subscribe, session.getState)`.
 */
export class Session {
  readonly #module: EmulatorModule;
  readonly #platform: Platform;
  readonly #listeners = new Set<() => void>();
  readonly #keyboard: Keyboard;
  /** The devices the user chose for players, kept while the device stays connected. */
  #choices: Partial<Devices> = {};
  /** What each pad held at the last poll, to act once per press. */
  readonly #edges = new ActionEdges();
  /** Whether the pads are kept from acting, while their controls are being bound. */
  #padsHeld = false;
  readonly #unwatchPads: () => void;
  readonly #pacer = new FramePacer();
  /** The state before each recent frame, for stepping back and rewinding. */
  readonly #history = new StateHistory<Moment>(HISTORY_FRAMES);
  #emulator: Emulator | undefined;
  /** The running game's ROM's SHA-256, which keys its save and its state. */
  #romKey: string | undefined;
  /** The running game's ROM, to download. */
  #rom: Uint8Array | undefined;
  /** Opening the sound card, which happens once. */
  #audioOpening: Promise<void> | undefined;
  #audio: AudioOutput | undefined;
  /** Why the sound card could not be opened, if it could not. */
  #audioError: string | undefined;
  #state = INITIAL;
  #frameHandle: number | undefined;
  #frameTimes: number[] = [];
  #nextProgramId = 1;
  /** The running game's battery save, if its cartridge has a battery. */
  #save: BatterySave | undefined;
  /** What the running program was started from, to start it again. */
  #parts: ProgramParts | undefined;

  constructor(module: EmulatorModule, platform: Platform) {
    this.#module = module;
    this.#platform = platform;
    const bindings = parseBindings(platform.settings.read(BINDINGS_KEY));
    this.#keyboard = new Keyboard(bindings.keyboard);
    const pads = connectedPads(platform.gamepads());
    this.#state = {
      ...INITIAL,
      bindings,
      pads,
      devices: assignDevices(pads, this.#choices),
      exhibit: switchedOn(module),
    };
    this.#unwatchPads = platform.watchGamepads(() => {
      this.#refreshPads();
    });
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  readonly getState = (): SessionState => this.#state;

  /**
   * Loads the program among `files` (a ROM, and optionally its `.dbg` and
   * sources) and starts running it. Problems are reported in the state.
   *
   * Call it from a user's action, such as a click or a drop: browsers only
   * let a page start making sound after one.
   */
  async open(files: readonly OpenedFile[]): Promise<void> {
    const audio = this.openAudio();
    const picked = pickProgram(files);
    if (picked === undefined) {
      const save = pickSave(files, undefined);
      if (save === undefined) {
        this.#update({ error: "No .nes file among the files opened." });
      } else {
        await this.importSave(save.path, new Uint8Array(await save.file.arrayBuffer()));
      }
      return;
    }
    const { rom, debug } = picked;
    const save = pickSave(files, rom);
    await this.#load(
      {
        romName: rom.path,
        rom: async () => new Uint8Array(await rom.file.arrayBuffer()),
        debug:
          debug === undefined ? undefined : { name: debug.path, text: () => debug.file.text() },
        candidates: files.map((file) => ({ ...file, text: () => file.file.text() })),
        save:
          save === undefined
            ? undefined
            : {
                name: save.path,
                bytes: async () => new Uint8Array(await save.file.arrayBuffer()),
              },
      },
      audio,
    );
  }

  /**
   * Runs a program built from source. Like {@link open}, call it from a
   * user's action, or after {@link openAudio} was.
   */
  async run(program: BuiltProgram): Promise<void> {
    const audio = this.openAudio();
    const encoder = new TextEncoder();
    await this.#load(
      {
        romName: program.romName,
        rom: () => Promise.resolve(program.rom),
        debug: { name: "Debug information", text: () => Promise.resolve(program.debugInfo) },
        candidates: Array.from(program.sources, ([path, text]) => ({
          path,
          size: encoder.encode(text).length,
          text: () => Promise.resolve(text),
        })),
        save: undefined,
      },
      audio,
    );
  }

  /**
   * Opens the sound card, the first time it is called. Browsers only let a
   * page make sound after a user's action, so call it from one, before any
   * work that takes time.
   */
  openAudio(): Promise<void> {
    this.#audioOpening ??= this.#platform.openAudio().then(
      (output) => {
        output.setVolume(this.#effectiveVolume());
        output.resume();
        this.#audio = output;
      },
      (error: unknown) => {
        this.#audioError = errorMessage(error);
      },
    );
    return this.#audioOpening;
  }

  /** Starts `parts`' program, replacing the one running. */
  async #load(parts: ProgramParts, audio: Promise<void>): Promise<void> {
    const { romName, debug } = parts;
    let emulator: Emulator;
    let rom: Uint8Array | undefined;
    try {
      rom = await parts.rom();
      emulator = this.#module.start(rom);
    } catch (error) {
      const mapper = rom === undefined ? undefined : this.#module.mapperOf(rom);
      const runs = this.#module.boards.some((board) => board.mapper === mapper);
      this.#update({
        error: `${romName}: ${errorMessage(error)}`,
        errorMapper: runs ? undefined : mapper,
      });
      return;
    }

    const warnings: string[] = [];
    let sourceFiles: readonly SourceFile[] = [];
    let sources: (readonly string[] | undefined)[] = [];
    if (debug !== undefined) {
      try {
        emulator.loadDebugInfo(await debug.text());
        sourceFiles = emulator.sourceFiles();
        const match = matchSources(sourceFiles, parts.candidates);
        sources = await Promise.all(
          match.found.map(async (file) =>
            file === undefined ? undefined : lines(await file.text()),
          ),
        );
        if (match.missing.length > 0) {
          warnings.push(`Source not found: ${match.missing.join(", ")}.`);
        }
        if (match.stale.length > 0) {
          warnings.push(`Source changed since the ROM was built: ${match.stale.join(", ")}.`);
        }
      } catch (error) {
        warnings.push(`${debug.name}: ${errorMessage(error)}`);
      }
    }

    await audio;
    if (this.#audio !== undefined) {
      emulator.setSampleRate(this.#audio.sampleRate);
    } else if (this.#audioError !== undefined) {
      warnings.push(`Sound is unavailable: ${this.#audioError}`);
    }

    this.#stop();
    // The game being replaced is saved before the new one's save is read,
    // in case they are the same game.
    const leaving = this.#save?.flush();
    this.#emulator?.free();
    this.#emulator = undefined;
    this.#save = undefined;
    await leaving;
    const cartridge = emulator.cartridge();
    const key = await romKey(rom);
    const savedStates = await this.#platform.states.list(key).catch(() => []);
    if (cartridge.battery) {
      if (parts.save !== undefined) {
        warnings.push(...(await this.#keepImportedSave(parts.save, key, romName, cartridge)));
      }
      const restored = await BatterySave.restore(
        this.#platform.saves,
        key,
        romName,
        emulator,
        (message) => {
          this.#update({ error: message });
        },
      );
      this.#save = restored.save;
      if (restored.warning !== undefined) {
        warnings.push(restored.warning);
      }
    } else if (parts.save !== undefined) {
      warnings.push(`${parts.save.name} was not loaded: ${romName}'s cartridge has no battery.`);
    }
    this.#emulator = emulator;
    this.#romKey = key;
    this.#rom = rom;
    this.#history.clear();
    this.#parts = { ...parts, save: undefined };
    this.#frameTimes = [];
    const { volume, muted, bindings, pads, devices } = this.#state;
    this.#update({
      ...INITIAL,
      volume,
      muted,
      bindings,
      pads,
      devices,
      savedStates,
      program: {
        id: this.#nextProgramId++,
        key,
        romName,
        cartridge,
        files: sourceFiles,
        sources,
        warnings,
      },
    });
    this.play();
  }

  /** Keeps a save opened as a file as the game's save, if it fits. Returns warnings for the user. */
  async #keepImportedSave(
    save: NonNullable<ProgramParts["save"]>,
    key: string,
    romName: string,
    cartridge: Cartridge,
  ): Promise<string[]> {
    try {
      const ram = await save.bytes();
      if (ram.length !== cartridge.prgRamLength) {
        return [
          `${save.name} was not loaded: it is ${String(ram.length)} bytes, but the cartridge's battery-backed RAM is ${String(cartridge.prgRamLength)}.`,
        ];
      }
      await this.#platform.saves.save(key, { romName, ram });
      return [];
    } catch (error) {
      return [`${save.name} was not loaded: ${errorMessage(error)}`];
    }
  }

  /**
   * Replaces the running game's save with `ram`, as read from the `.sav`
   * file `name`, and restarts the game with it, as if the cartridge had
   * been swapped for one holding that save.
   */
  async importSave(name: string, ram: Uint8Array): Promise<void> {
    const parts = this.#parts;
    const cartridge = this.#state.program?.cartridge;
    if (parts === undefined || this.#save === undefined || cartridge === undefined) {
      this.#update({
        error: `${name} is a battery save: open it with its ROM, or while a game with a battery runs.`,
      });
      return;
    }
    if (ram.length !== cartridge.prgRamLength) {
      this.#update({
        error: `${name} was not loaded: it is ${String(ram.length)} bytes, but the cartridge's battery-backed RAM is ${String(cartridge.prgRamLength)}.`,
      });
      return;
    }
    // The running game's RAM is discarded, not saved over the import.
    this.#save = undefined;
    await this.#load(
      { ...parts, save: { name, bytes: () => Promise.resolve(ram) } },
      this.openAudio(),
    );
  }

  /**
   * Erases the running game's save and restarts the game without it, as if
   * its battery had been taken out.
   */
  async eraseSave(): Promise<void> {
    const parts = this.#parts;
    const save = this.#save;
    if (parts === undefined || save === undefined) {
      return;
    }
    // Dropped first, so the RAM still in the game is not saved again.
    this.#save = undefined;
    try {
      await save.erase();
    } catch (error) {
      this.#save = save;
      this.#update({ error: `The save could not be erased: ${errorMessage(error)}` });
      return;
    }
    await this.#load(parts, this.openAudio());
  }

  /**
   * The running game's save as a `.sav` file: its battery-backed RAM byte for
   * byte, the form other emulators keep saves in. Undefined without a battery.
   */
  saveFile(): ExportedFile | undefined {
    const ram = this.#emulator?.saveRam();
    const program = this.#state.program;
    if (ram === undefined || program === undefined) {
      return undefined;
    }
    return { name: `${stem(program.romName)}.sav`, bytes: new Uint8Array(ram) };
  }

  /** The running game's ROM as a `.nes` file; for a project, the one its last good build made. */
  romFile(): ExportedFile | undefined {
    const program = this.#state.program;
    if (this.#rom === undefined || program === undefined) {
      return undefined;
    }
    return { name: `${stem(program.romName)}.nes`, bytes: new Uint8Array(this.#rom) };
  }

  /**
   * The running game's saved states, each the core's own bytes: one as a
   * `.state` file, several as a `.zip` of them, numbered from the oldest
   * and dated when they were saved. Undefined if none is kept, or if they
   * cannot be read, which is reported in the state.
   */
  async statesFile(): Promise<ExportedFile | undefined> {
    const key = this.#romKey;
    const { program, savedStates } = this.#state;
    if (key === undefined || program === undefined) {
      return undefined;
    }
    const name = stem(program.romName);
    try {
      const loaded = await Promise.all(
        savedStates.map(({ id }) => this.#platform.states.load(key, id)),
      );
      const states = loaded.filter((state) => state !== undefined).reverse();
      const [first] = states;
      if (first === undefined) {
        return undefined;
      }
      if (states.length === 1) {
        return { name: `${name}.state`, bytes: new Uint8Array(first.state) };
      }
      const entries = states.map(({ state, savedAt }, index): ArchiveEntry => ({
        path: `${name}-${String(index + 1)}.state`,
        data: state,
        modified: savedAt,
      }));
      return { name: `${name}-states.zip`, bytes: packArchive(entries) };
    } catch (error) {
      this.#update({ error: `The saved states could not be read: ${errorMessage(error)}` });
      return undefined;
    }
  }

  /**
   * Puts away the program running, saving its game first, and goes back to
   * having nothing open: the home page's console, switched on afresh.
   */
  close(): void {
    this.#stop();
    void this.#save?.flush();
    this.#save = undefined;
    this.#history.clear();
    this.#emulator?.free();
    this.#emulator = undefined;
    this.#romKey = undefined;
    this.#rom = undefined;
    this.#parts = undefined;
    this.#frameTimes = [];
    const { volume, muted, bindings, pads, devices } = this.#state;
    this.#update({
      ...INITIAL,
      volume,
      muted,
      bindings,
      pads,
      devices,
      exhibit: switchedOn(this.#module),
    });
  }

  /** Tells the user why something they opened could not be, keeping the program that runs. */
  reportError(message: string): void {
    this.#update({ error: message });
  }

  /** Runs at the console's own frame rate. */
  play(): void {
    if (this.#emulator === undefined || this.#state.status === "running") {
      return;
    }
    this.#pacer.reset();
    this.#audio?.resume();
    this.#update({ status: "running", selected: undefined, error: undefined });
    this.#loop();
  }

  /** Stops running, and selects the newest event. */
  pause(): void {
    if (this.#state.status !== "running") {
      return;
    }
    this.#stop();
    void this.#save?.flush();
    this.#update({
      status: "paused",
      fps: 0,
      rewinding: false,
      selected: this.#newestEvent(),
    });
    this.#loop();
  }

  /**
   * Presses the console's reset button. The game starts again from its
   * reset vector, keeping RAM and its save, as games expect of a reset.
   * While paused, the reset's cycles are shown at once.
   */
  reset(): void {
    const emulator = this.#emulator;
    if (emulator === undefined) {
      return;
    }
    emulator.reset();
    if (this.#state.status === "paused") {
      this.#publish(emulator, {});
      this.#update({ selected: this.#newestEvent() });
    }
  }

  /** While paused: runs to the end of the frame. */
  stepFrame(): void {
    this.#stepWhilePaused((emulator) => {
      this.#runFrame(emulator);
    });
  }

  /**
   * While paused: goes back a frame. The state from before the frame shown
   * is dropped, and the frame before that runs again from its own state,
   * so it comes back with every cycle recorded.
   */
  stepBack(): void {
    const emulator = this.#emulator;
    if (emulator === undefined || this.#state.status !== "paused") {
      return;
    }
    try {
      if (!this.#goBack(emulator)) {
        return;
      }
      emulator.takeAudio();
      this.#publish(emulator, { error: undefined });
    } catch (error) {
      this.#publish(emulator, { error: errorMessage(error) });
    }
    this.#update({ selected: this.#newestEvent() });
  }

  /**
   * The rewind key went down: while running, runs backwards, a frame for
   * each frame shown, until {@link stopRewind}; while paused, steps back.
   */
  startRewind(): void {
    if (this.#state.status === "paused") {
      this.stepBack();
    } else if (this.#state.status === "running" && !this.#state.rewinding) {
      this.#update({ rewinding: true });
    }
  }

  /** The rewind key came up: runs at the chosen speed again. */
  stopRewind(): void {
    if (this.#state.rewinding) {
      this.#update({ rewinding: false });
    }
  }

  /** Runs a step slower, from fast forward ×4 down to rewind ×4. */
  slower(): void {
    this.#update({ speed: slower(this.#state.speed) });
  }

  /** Runs a step faster, from rewind ×4 up to fast forward ×4. */
  faster(): void {
    this.#update({ speed: faster(this.#state.speed) });
  }

  setSpeed(speed: Speed): void {
    this.#update({ speed });
  }

  /** Keeps the console's state now as the game's newest saved state, dropping the oldest of a full set. */
  async saveState(): Promise<void> {
    const emulator = this.#emulator;
    const key = this.#romKey;
    const program = this.#state.program;
    if (emulator === undefined || key === undefined || program === undefined) {
      return;
    }
    const snapshot = this.#state.snapshot;
    if (snapshot === undefined) {
      return;
    }
    try {
      const savedStates = await this.#platform.states.save(key, {
        romName: program.romName,
        state: emulator.saveState(),
        frame: snapshot.frame,
        picture: statePicture(snapshot.picture),
      });
      // Another game may have been opened while the state was kept.
      if (this.#romKey === key) {
        this.#update({ savedStates });
      }
    } catch (error) {
      this.#update({ error: `The state was not saved: ${errorMessage(error)}` });
    }
  }

  /** Brings back the game's saved state `id`, or its newest. Rewind starts afresh from there. */
  async loadState(id: number | undefined = this.#state.savedStates[0]?.id): Promise<void> {
    const key = this.#romKey;
    if (key === undefined) {
      return;
    }
    if (id === undefined) {
      this.#update({ error: "No state is saved for this game." });
      return;
    }
    let saved;
    try {
      saved = await this.#platform.states.load(key, id);
    } catch (error) {
      this.#update({ error: `The saved state could not be read: ${errorMessage(error)}` });
      return;
    }
    const emulator = this.#emulator;
    // Another game may have been opened while the state was read.
    if (emulator === undefined || this.#romKey !== key) {
      return;
    }
    if (saved === undefined) {
      this.#update({ error: "That state is no longer kept." });
      return;
    }
    try {
      emulator.loadState(saved.state);
    } catch (error) {
      this.#update({ error: `The saved state was not loaded: ${errorMessage(error)}` });
      return;
    }
    this.#history.clear();
    emulator.takeAudio();
    this.#publish(emulator, { error: undefined });
    this.#update({ selected: this.#newestEvent() });
  }

  /** While paused: runs one instruction. */
  stepInstruction(): void {
    this.#stepWhilePaused((emulator) => {
      emulator.stepInstruction();
    });
  }

  /** While paused: looks at the event at `index` in the current frame. */
  select(index: number): void {
    const count = this.#state.snapshot?.events.count ?? 0;
    if (this.#state.status !== "paused" || count === 0) {
      return;
    }
    this.#update({ selected: Math.min(Math.max(Math.round(index), 0), count - 1) });
  }

  /** Picks the pixel of the picture at column `x`, row `y`, kept within the picture. */
  pickPixel(x: number, y: number): void {
    const within = (value: number, size: number) =>
      Math.min(Math.max(Math.round(value), 0), size - 1);
    this.#update({ pixel: { x: within(x, PICTURE_WIDTH), y: within(y, PICTURE_HEIGHT) } });
  }

  /** Forgets the pixel picked, so none is marked or explained. */
  forgetPixel(): void {
    this.#update({ pixel: undefined });
  }

  /**
   * Sets the volume, from 0 to 1, and turns the sound on. 0 mutes it
   * instead, keeping the volume to come back to.
   */
  setVolume(volume: number): void {
    const clamped = Math.min(Math.max(volume, 0), 1);
    this.#update(clamped === 0 ? { muted: true } : { volume: clamped, muted: false });
    this.#applyVolume();
  }

  /** Turns the sound off, or back on at the volume it had. */
  toggleMute(): void {
    this.#update({ muted: !this.#state.muted });
    this.#applyVolume();
  }

  /**
   * A key went down. Returns whether it is bound, so the page can leave it
   * alone. A key the browser repeats while held acts once, except Rewind,
   * which steps back again each time while paused.
   */
  keyDown(code: string, repeat = false): boolean {
    const action = this.#keyboard.press(code);
    if (action === undefined) {
      return false;
    }
    if (isMetaAction(action) && (!repeat || action === "Rewind")) {
      this.#act(action);
    }
    return true;
  }

  /** A key came up. Returns whether it is bound. */
  keyUp(code: string): boolean {
    const action = this.#keyboard.release(code);
    if (action === "Rewind" && !this.#keyboard.holds("Rewind")) {
      this.stopRewind();
    }
    return action !== undefined;
  }

  /** Lets go of every key, as when the page loses focus. */
  releaseKeys(): void {
    this.#keyboard.releaseAll();
    this.stopRewind();
  }

  /**
   * Makes `code` the one key that does `action`. Returns false, changing
   * nothing, for a key the page keeps for itself.
   */
  bindKey(code: string, action: Action): boolean {
    const bindings = bindKey(this.#state.bindings, code, action);
    if (bindings === undefined) {
      return false;
    }
    this.#setBindings(bindings);
    return true;
  }

  /** Makes `control` the one pad control that does `action`. */
  bindControl(control: Control, action: Action): void {
    this.#setBindings(bindControl(this.#state.bindings, control, action));
  }

  /** Leaves `action` with no key. */
  unbindKeys(action: Action): void {
    this.#setBindings(unbindKeys(this.#state.bindings, action));
  }

  /** Leaves `action` with no pad control. */
  unbindControls(action: Action): void {
    this.#setBindings(unbindControls(this.#state.bindings, action));
  }

  /** Puts every key back as it first was. */
  resetKeyboard(): void {
    this.#setBindings({ ...this.#state.bindings, keyboard: DEFAULT_KEYBOARD });
  }

  /** Puts every pad control back as it first was. */
  resetController(): void {
    this.#setBindings({ ...this.#state.bindings, controller: DEFAULT_CONTROLLER });
  }

  /**
   * Chooses the device `player` plays with, while it stays connected. One
   * the other player has goes to them in exchange.
   */
  setDevice(player: Player, device: Device): void {
    this.#choices = chooseDevice(this.#choices, this.#state.devices, player, device);
    this.#refreshPads();
  }

  /**
   * Keeps the pads from playing or acting, while the user binds their
   * controls: pressing the one to save states must not save one.
   */
  holdPads(held: boolean): void {
    this.#padsHeld = held;
  }

  /** The pad at `index` as it is now, for watching which control the user presses. */
  readPad(index: number): PadState | undefined {
    return this.#platform.gamepads()[index] ?? undefined;
  }

  /** The colour of each of the 64 colour indices, as pictures are drawn. */
  get palette(): readonly Rgb[] {
    return this.#module.palette;
  }

  /** Every opcode, decoded as the CPU decodes it. */
  get opcodes(): readonly Opcode[] {
    return this.#module.opcodes;
  }

  /** Every board the emulator runs. */
  get boards(): readonly SupportedBoard[] {
    return this.#module.boards;
  }

  /**
   * What decided the colour of the pixel at (`x`, `y`) of `snapshot`'s
   * picture, found by running its frame again, from the state before it,
   * on a copy of the console with the PPU watching that pixel. Changes
   * nothing, so it can be asked while rendering.
   */
  explainPixel(snapshot: FrameSnapshot, x: number, y: number): Explanation {
    const emulator = this.#emulator;
    if (emulator === undefined) {
      return { kind: "unknown", reason: "Nothing is running." };
    }
    const before = this.#history.latest((moment) => moment.frame === snapshot.frame - 1);
    if (before === undefined) {
      return {
        kind: "unknown",
        reason: "Run a frame first: the console's state from before this picture is not kept.",
      };
    }
    try {
      const origin = emulator.explainPixel(before.state, x, y);
      return origin === undefined
        ? { kind: "unknown", reason: "The pixel was not drawn when its frame ran again." }
        : { kind: "explained", origin };
    } catch (error) {
      return { kind: "unknown", reason: errorMessage(error) };
    }
  }

  /**
   * Everything inside the chips as the instruction that made event `index`
   * of `snapshot` finished. The newest event's is the snapshot's own;
   * earlier ones are found by running the recording again on a copy of the
   * console, so this changes nothing and can be asked while rendering.
   */
  chipStateAt(snapshot: FrameSnapshot, index: number): ChipReading {
    if (index === snapshot.events.count - 1) {
      return { kind: "read", chips: snapshot.chips };
    }
    const emulator = this.#emulator;
    const cycle = snapshot.events.cycles[index];
    if (emulator === undefined || cycle === undefined) {
      return { kind: "unknown", reason: "That cycle is not in the recording." };
    }
    try {
      return { kind: "read", chips: emulator.chipStateAt(cycle) };
    } catch (error) {
      return { kind: "unknown", reason: errorMessage(error) };
    }
  }

  /** The instruction that last wrote the byte at `addr` of the PPU's memory, through `$2007`. */
  vramWriter(addr: number): Place | undefined {
    return this.#emulator?.vramWriter(addr);
  }

  /** A name for the byte at `place`: its I/O register, or the program's label. */
  placeName(place: Place): string | undefined {
    return this.#emulator?.placeName(place);
  }

  /** The source line that produced the byte at `place`. */
  locate(place: Place): SourceLocation | undefined {
    return this.#emulator?.locate(place);
  }

  /** Where the bytes the source line at `location` produced live. */
  placesOf(location: SourceLocation): SourcePlaces {
    return this.#emulator?.placesOf(location) ?? { romOffsets: [], addresses: [] };
  }

  /**
   * Saves the running game's battery-backed RAM now, if it changed: for when
   * the page may be closed, such as when it is hidden.
   */
  flushSave(): Promise<void> {
    return this.#save?.flush() ?? Promise.resolve();
  }

  /** Stops running, saves the game, and releases the emulator and the sound card. */
  dispose(): void {
    this.#stop();
    void this.#save?.flush();
    this.#save = undefined;
    this.#history.clear();
    this.#emulator?.free();
    this.#emulator = undefined;
    this.#romKey = undefined;
    this.#rom = undefined;
    this.#audio?.close();
    this.#audio = undefined;
    this.#audioOpening = undefined;
    this.#unwatchPads();
  }

  /**
   * Each display refresh while a game runs: polls the pads, then runs the
   * frames due at the chosen speed. While paused with a pad connected, it
   * only polls, so the pad's controls still work.
   */
  readonly #tick = (time: number): void => {
    this.#frameHandle = undefined;
    this.#pollPads();
    const emulator = this.#emulator;
    if (emulator !== undefined && this.#state.status === "running") {
      this.#runDue(emulator, time);
    }
    this.#loop();
  };

  /** Runs the frames due at `time`, at the chosen speed, and shows the last. */
  #runDue(emulator: Emulator, time: number): void {
    const { rewinding } = this.#state;
    const speed = rewinding ? -1 : this.#state.speed;
    // Fast forward runs one refresh's worth at a time: where the console
    // cannot keep up, catching up on missed refreshes as well would only
    // leave longer between pictures.
    const due = Math.min(this.#pacer.framesDue(time), speed > 1 ? 1 : Infinity);
    let ran = 0;
    try {
      for (let i = 0; i < due; i++) {
        if (speed > 0) {
          for (let frame = 0; frame < speed; frame++) {
            this.#applyInput(emulator);
            this.#runFrame(emulator);
          }
          ran += speed;
        } else if (this.#goBack(emulator, -speed)) {
          ran -= speed;
        } else {
          // Rewound as far as the history goes: a held rewind holds there,
          // and a rewinding speed gives way to running forwards.
          if (!rewinding) {
            this.#update({ speed: 1 });
          }
          break;
        }
      }
    } catch (error) {
      this.#stop();
      this.#publish(emulator, { status: "paused", fps: 0, error: errorMessage(error) });
      return;
    }
    if (due > 0) {
      this.#save?.tick(time);
      if (speed === 1) {
        this.#playAudio(emulator);
      } else {
        // Frames run backwards would only sound like noise, and frames run
        // faster than the sound card plays would pile up in its queue.
        emulator.takeAudio();
      }
      this.#frameTimes.push(...Array<number>(ran).fill(time));
      this.#frameTimes = this.#frameTimes.filter((at) => at > time - FPS_WINDOW_MS);
      this.#publish(emulator, { fps: this.#frameTimes.length });
    }
  }

  /** Asks for the next display refresh, if there is a game running, or paused with a pad to poll. */
  #loop(): void {
    const { status, pads } = this.#state;
    const wanted =
      this.#emulator !== undefined &&
      (status === "running" || (status === "paused" && pads.length > 0));
    if (wanted && this.#frameHandle === undefined) {
      this.#frameHandle = this.#platform.requestFrame(this.#tick);
    }
  }

  /** Does the emulator's own actions the pads' controls were pressed or let go for. */
  #pollPads(): void {
    const gamepads = this.#platform.gamepads();
    const { bindings, pads } = this.#state;
    for (const info of pads) {
      const pad = gamepads[info.index];
      if (pad == null) {
        continue;
      }
      const { pressed, released } = this.#edges.update(
        info.index,
        padActions(pad, bindings.controller),
      );
      if (this.#padsHeld) {
        continue;
      }
      for (const action of pressed) {
        if (isMetaAction(action)) {
          this.#act(action);
        }
      }
      if (released.includes("Rewind")) {
        this.stopRewind();
      }
    }
  }

  /** Does one of the emulator's own actions, as its key or control went down. */
  #act(action: MetaAction): void {
    switch (action) {
      case "Pause":
        if (this.#state.status === "running") {
          this.pause();
        } else {
          this.play();
        }
        break;
      case "Rewind":
        this.startRewind();
        break;
      case "Slower":
        this.slower();
        break;
      case "Faster":
        this.faster();
        break;
      case "SaveState":
        void this.saveState();
        break;
      case "LoadState":
        void this.loadState();
        break;
      case "Mute":
        this.toggleMute();
        break;
    }
  }

  #stepWhilePaused(step: (emulator: Emulator) => void): void {
    const emulator = this.#emulator;
    if (emulator === undefined || this.#state.status !== "paused") {
      return;
    }
    try {
      this.#applyInput(emulator);
      step(emulator);
      // Stepping is for looking, not listening: a few cycles of sound at a
      // time would only crackle.
      emulator.takeAudio();
      this.#publish(emulator, { error: undefined });
    } catch (error) {
      this.#publish(emulator, { error: errorMessage(error) });
    }
    this.#update({ selected: this.#newestEvent() });
  }

  /** Runs a frame, keeping the state before it for stepping back. */
  #runFrame(emulator: Emulator): void {
    this.#history.push({ state: emulator.saveState(), frame: emulator.frameCount() });
    emulator.runFrame();
  }

  /**
   * Goes back `count` frames, or as many as the history holds, running only
   * the last of them again (see {@link stepBack}). Returns whether there was
   * one to go back to.
   */
  #goBack(emulator: Emulator, count = 1): boolean {
    const before = this.#history.back(count);
    if (before === undefined) {
      return false;
    }
    emulator.loadState(before.state);
    emulator.runFrame();
    return true;
  }

  /** Sends the sound of the frames just run to the sound card. */
  #playAudio(emulator: Emulator): void {
    const samples = emulator.takeAudio();
    if (this.#audio !== undefined) {
      this.#audio.play(samples);
      emulator.setAudioRateScale(rateScale(this.#audio.queuedSeconds));
    }
  }

  #applyVolume(): void {
    this.#audio?.setVolume(this.#effectiveVolume());
  }

  #effectiveVolume(): number {
    return this.#state.muted ? 0 : this.#state.volume;
  }

  /** Sets each controller's buttons from the device its player plays with. */
  #applyInput(emulator: Emulator): void {
    const gamepads = this.#platform.gamepads();
    const { bindings, devices } = this.#state;
    for (const player of PLAYERS) {
      const device = devices[player];
      let buttons = 0;
      if (device.kind === "keyboard") {
        buttons = this.#keyboard.buttons();
      } else if (device.kind === "pad" && !this.#padsHeld) {
        const pad = gamepads[device.index];
        buttons = pad == null ? 0 : buttonBits(padActions(pad, bindings.controller));
      }
      emulator.setButtons(PORTS[player], withoutOpposites(buttons));
    }
  }

  #setBindings(bindings: Bindings): void {
    this.#keyboard.rebind(bindings.keyboard);
    this.#platform.settings.write(BINDINGS_KEY, serializeBindings(bindings));
    this.#update({ bindings });
  }

  /** Lists the pads connected now, forgetting choices of pads that are gone, and gives out the devices. */
  #refreshPads(): void {
    const pads = connectedPads(this.#platform.gamepads());
    this.#choices = keepConnected(this.#choices, pads);
    this.#edges.keepOnly(new Set(pads.map((pad) => pad.index)));
    this.#update({ pads, devices: assignDevices(pads, this.#choices) });
    this.#loop();
  }

  #publish(emulator: Emulator, changes: Partial<SessionState>): void {
    const snapshot = emulator.snapshot();
    this.#update({
      ...changes,
      history: Math.max(this.#history.length - 1, 0),
      snapshot,
      summary: summarize(snapshot.events),
      traffic: frameTraffic(snapshot.events, snapshot.video),
    });
  }

  #newestEvent(): number | undefined {
    const count = this.#state.snapshot?.events.count ?? 0;
    return count === 0 ? undefined : count - 1;
  }

  #stop(): void {
    if (this.#frameHandle !== undefined) {
      this.#platform.cancelFrame(this.#frameHandle);
      this.#frameHandle = undefined;
    }
  }

  #update(changes: Partial<SessionState>): void {
    // A new error, or none, takes the board the last one named with it.
    const errorMapper = "error" in changes ? changes.errorMapper : this.#state.errorMapper;
    this.#state = { ...this.#state, ...changes, errorMapper };
    for (const listener of this.#listeners) {
      listener();
    }
  }
}

function lines(text: string): string[] {
  return text.split(/\r?\n/);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
