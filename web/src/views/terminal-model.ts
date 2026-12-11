import { Category } from "../trace/categories";
import { AccessKind, placeAt, type EventColumns, type SourcePlaces } from "../trace/events";

/**
 * The first event in the frame that fetched an opcode from one of `places`:
 * where the frame first ran a source line.
 */
export function firstFetchAt(events: EventColumns, places: SourcePlaces): number | undefined {
  const romOffsets = new Set(places.romOffsets);
  const addresses = new Set(places.addresses);
  for (let i = 0; i < events.count; i++) {
    if (events.kinds[i] !== AccessKind.OpcodeFetch) {
      continue;
    }
    const { addr, romOffset } = placeAt(events, i);
    if (romOffset === undefined ? addresses.has(addr) : romOffsets.has(romOffset)) {
      return i;
    }
  }
  return undefined;
}

const OAM_DMA = 0x4014;

/**
 * The event whose instruction caused event `index`. Usually that is the event
 * itself, but the CPU only halts for sprite DMA at its next read, inside the
 * following instruction, so sprite DMA cycles are credited to the `$4014`
 * write that started them. Sample DMA is the APU's own doing, so its cycles
 * stay with the instruction they interrupted.
 */
export function causeOf(events: EventColumns, index: number): number {
  const kind = events.kinds[index];
  if (
    kind !== AccessKind.OamHalted &&
    kind !== AccessKind.OamRead &&
    kind !== AccessKind.OamWrite
  ) {
    return index;
  }
  for (let i = index; i >= 0; i--) {
    if (events.addrs[i] === OAM_DMA && events.kinds[i] === AccessKind.Write) {
      return i;
    }
  }
  return index;
}

/**
 * Squeezes a frame's event categories into `columns` slices for the scrub
 * bar, keeping the most notable category in each slice.
 */
export function scrubCategories(categories: Uint8Array, columns: number): Uint8Array {
  const strip = new Uint8Array(columns).fill(Category.Cpu);
  if (categories.length === 0) {
    return strip;
  }
  for (let i = 0; i < categories.length; i++) {
    const column = Math.floor((i * columns) / categories.length);
    strip[column] = Math.min(strip[column] ?? Category.Cpu, categories[i] ?? Category.Cpu);
  }
  return strip;
}

/** The event under a point `fraction` of the way along a frame of `count` events. */
export function eventAtFraction(fraction: number, count: number): number {
  return Math.min(Math.max(Math.floor(fraction * count), 0), Math.max(count - 1, 0));
}

/** Hexadecimal, upper case, padded to `digits`. */
export function hex(value: number, digits: number): string {
  return value.toString(16).toUpperCase().padStart(digits, "0");
}
