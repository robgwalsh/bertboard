/**
 * The pins of an opened chip, all the way in: what each is, for its
 * tooltip, and what the selected cycle put on it, where the emulator knows.
 */

import { AccessKind } from "../../trace/events";
import type { PartInfo } from "../hardware-parts";
import { pinInfo } from "../netlist/pin-info";
import type { DiePart, PlannedChip } from "./chip-plan";
import type { CycleAt } from "./die";

/** What the pin `number` of `chip` is and joins, outside the chip and in. */
export function runInfo(chip: PlannedChip, number: number, parts: readonly DiePart[]): PartInfo {
  const name = chip.pinNames[number - 1] ?? String(number);
  const about: PartInfo =
    chip.ref === undefined
      ? { name: `Pin ${String(number)}`, part: name, paragraphs: [], facts: [] }
      : pinInfo(chip.ref, number);
  const inside = (chip.serves[number] ?? []).map(
    (id) => parts.find((part) => part.id === id)?.info.name ?? id,
  );
  return inside.length === 0
    ? about
    : { ...about, facts: [...about.facts, { label: "Inside", value: inside.join(", ") }] };
}

/** The levels on pins, by pin: true for high. */
export type Levels = ReadonlyMap<number, boolean>;

/** `count` pins from `first`, going up or down, as the bits of `value` from bit 0. */
function bus(first: number, count: number, step: 1 | -1, value: number): [number, boolean][] {
  return Array.from({ length: count }, (_, bit) => [
    first + step * bit,
    ((value >> bit) & 1) !== 0,
  ]);
}

/** Whether the cycle writes: the CPU's own, or sprite DMA's to the PPU. */
function writes(cycle: CycleAt): boolean {
  return cycle.kind === AccessKind.Write || cycle.kind === AccessKind.OamWrite;
}

/** The APU's status register, whose reads never leave the chip. */
const APU_STATUS = 0x4015;

/** What `cycle` put on the CPU's address, data and R/W pins. */
export function cpuLevels(cycle: CycleAt): Levels {
  const inside = cycle.addr === APU_STATUS && !writes(cycle);
  return new Map([
    ...bus(4, 16, 1, cycle.addr),
    ...(inside ? [] : bus(28, 8, -1, cycle.data)),
    [34, !writes(cycle)] as const,
  ]);
}

/** What `cycle` put on the PPU's side of the CPU's bus, if it was for the PPU. */
export function ppuLevels(cycle: CycleAt): Levels {
  if (cycle.addr < 0x2000 || cycle.addr >= 0x4000) {
    return new Map([[13, true]]);
  }
  return new Map([
    [1, !writes(cycle)] as const,
    ...bus(2, 8, 1, cycle.data),
    ...bus(12, 3, -1, cycle.addr & 7),
    [13, false] as const,
  ]);
}
