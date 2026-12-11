import type { ChipState, Opcode } from "../../chip-state";
import type { Cartridge, FrameSnapshot, Rgb } from "../../emulator";
import type { ChipReading } from "../../session";
import type { Place } from "../../trace/events";
import type { FrameTraffic } from "../../trace/traffic";
import type { ControllerFrame } from "../../views/controller-model";
import type { CycleAt } from "../../views/dies/die";
import type { ZoomStart, ZoomView } from "../../views/hardware-zoom";
import type { PartProps } from "./use-part-tooltip";

/** The controllers this frame: how the program read them, and what was held. */
export interface PadsState {
  readonly frame: ControllerFrame;
  /** The buttons held on ports 1 and 2, as `Button` bits. */
  readonly held: readonly [number, number];
}

/** What the chip views ask of the running console. */
export interface HardwareInspector {
  /** Everything inside the chips as the instruction holding event `index` finished. */
  readonly chipsAt: (index: number) => ChipReading;
  /** A name for the byte at `place`: its register, or the program's label. */
  readonly placeName: (place: Place) => string | undefined;
  /** The instruction that last wrote the PPU's byte at `addr` through `$2007`. */
  readonly vramWriter: (addr: number) => Place | undefined;
  /** The colour of each of the 64 colour indices. */
  readonly palette: readonly Rgb[];
  /** Every opcode, as the CPU decodes it. */
  readonly opcodes: readonly Opcode[];
}

/** What every chip view is drawn from. */
export interface ChipViewProps {
  readonly snapshot: FrameSnapshot;
  readonly traffic: FrameTraffic;
  readonly cartridge: Cartridge;
  readonly pads: PadsState;
  /** The chips as the selected cycle's instruction left them. */
  readonly chips: ChipState;
  /** The selected cycle, or the newest when nothing is selected. */
  readonly cycle: CycleAt | undefined;
  readonly inspector: HardwareInspector;
  readonly partProps: PartProps;
  readonly hovered: string | undefined;
  /** Zooms further in, to `view`, growing it out of `start`. */
  readonly onZoom: (view: ZoomView, start: ZoomStart) => void;
}
