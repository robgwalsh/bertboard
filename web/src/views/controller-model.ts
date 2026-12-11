/**
 * How the program read the controllers in a frame, replayed from its bus
 * events by the rules the board follows (`board.rs`, `controller.rs`): a
 * write to `$4016` sets the strobe on both ports; while it is high a port
 * keeps reporting A; once it falls, each run of consecutive reads of a port
 * reports one button and shifts to the next, A first, then ones after the
 * eighth. A sample DMA that interrupts a read repeats it after the DMA's own
 * read, so the read shifts twice and the program gets the button after the
 * one it asked for.
 *
 * https://www.nesdev.org/wiki/Standard_controller
 * https://www.nesdev.org/wiki/Controller_reading
 */

import { AccessKind, type EventColumns } from "../trace/events";

/** The ports' addresses: port 1, which also takes the strobe, and port 2. */
export const PORT_ADDRESSES = [0x4016, 0x4017] as const;

/** Bits a standard controller reports: eight buttons, then ones. */
export const BUTTON_COUNT = 8;

/** One read of a port by the program. */
export interface PortRead {
  /** The read's cycle, by index into the frame's events. */
  readonly index: number;
  /** The `$4016` write that last set the strobe, by event index; undefined before the frame's first. */
  readonly strobe: number | undefined;
  /** Bit 0 of the byte read: 1 if the button was held. */
  readonly bit: number;
  /**
   * The button the program was after, by how many reads it had made since
   * the strobe: 0 for A to 7 for Right, 8 and on past the buttons. Undefined
   * before the frame's first strobe.
   */
  readonly intended: number | undefined;
  /** The button the controller reported, by how far it had shifted. */
  readonly reported: number | undefined;
}

/** What one port did in the frame. */
export interface PortActivity {
  readonly reads: readonly PortRead[];
  /**
   * Shifts the program never saw, by the event index of the read that made
   * them: a DMA halt's read of the port that no read of the CPU's followed
   * on the next cycle.
   */
  readonly lost: readonly number[];
}

/** The frame's strobe writes and both ports' reads. */
export interface ControllerFrame {
  /** Writes to `$4016`, by event index. */
  readonly strobes: readonly number[];
  readonly ports: readonly [PortActivity, PortActivity];
}

function isWrite(kind: number): boolean {
  return kind === AccessKind.Write || kind === AccessKind.OamWrite;
}

/** Whether a read was the CPU's own, which hands the byte to the program. */
function isCpuRead(kind: number): boolean {
  return kind === AccessKind.Read || kind === AccessKind.OpcodeFetch;
}

/** One port's state as the frame is replayed; undefined where the frame does not say. */
interface PortReplay {
  readonly address: number;
  readonly reads: PortRead[];
  readonly lost: number[];
  /** Shifts since the strobe fell. */
  shifts: number | undefined;
  /** The program's reads since the strobe fell. */
  asked: number | undefined;
  /** The button the run of reads going on now reports. */
  reporting: number | undefined;
  /** The read that began the run going on now, while the CPU has not read in it. */
  unseen: number | undefined;
}

/** Replays the frame's controller traffic: every strobe, and every read of each port. */
export function controllerFrame(events: EventColumns): ControllerFrame {
  const strobes: number[] = [];
  const ports: readonly [PortReplay, PortReplay] = [
    replay(PORT_ADDRESSES[0]),
    replay(PORT_ADDRESSES[1]),
  ];
  let strobeHigh: boolean | undefined;
  for (let i = 0; i < events.count; i++) {
    const addr = events.addrs[i] ?? 0;
    const kind = events.kinds[i] ?? AccessKind.Read;
    if (isWrite(kind)) {
      if (addr === PORT_ADDRESSES[0]) {
        strobes.push(i);
        strobeHigh = ((events.data[i] ?? 0) & 1) !== 0;
        for (const port of ports) {
          port.shifts = 0;
          port.asked = 0;
        }
      }
      continue;
    }
    const port = ports.find((candidate) => candidate.address === addr);
    if (port === undefined) {
      continue;
    }
    // The board shifts once per run of consecutive reads of a port.
    const previous = i - 1;
    const repeated =
      previous >= 0 &&
      !isWrite(events.kinds[previous] ?? AccessKind.Write) &&
      events.addrs[previous] === addr;
    if (!repeated) {
      flushUnseen(port);
      port.unseen = i;
      port.reporting = strobeHigh === true ? 0 : port.shifts;
      if (strobeHigh === false && port.shifts !== undefined) {
        port.shifts++;
      }
    }
    if (isCpuRead(kind)) {
      port.unseen = undefined;
      port.reads.push({
        index: i,
        strobe: strobes.at(-1),
        bit: (events.data[i] ?? 0) & 1,
        intended: strobeHigh === true ? 0 : port.asked,
        reported: port.reporting,
      });
      if (strobeHigh === false && port.asked !== undefined) {
        port.asked++;
      }
    }
  }
  for (const port of ports) {
    flushUnseen(port);
  }
  return {
    strobes,
    ports: [activity(ports[0]), activity(ports[1])],
  };
}

function replay(address: number): PortReplay {
  return {
    address,
    reads: [],
    lost: [],
    shifts: undefined,
    asked: undefined,
    reporting: undefined,
    unseen: undefined,
  };
}

/** Counts the run that just ended as lost if the CPU never read in it. */
function flushUnseen(port: PortReplay): void {
  if (port.unseen !== undefined) {
    port.lost.push(port.unseen);
    port.unseen = undefined;
  }
}

function activity({ reads, lost }: PortReplay): PortActivity {
  return { reads, lost };
}

/** A port's reads split into polls: each run of reads after the same strobe, in order. */
export function polls(reads: readonly PortRead[]): PortRead[][] {
  const groups: PortRead[][] = [];
  for (const read of reads) {
    const last = groups.at(-1);
    if (last !== undefined && last[0]?.strobe === read.strobe) {
      last.push(read);
    } else {
      groups.push([read]);
    }
  }
  return groups;
}

/** The bit a standard controller holding `buttons` reports for button `position`. */
export function reportedBit(buttons: number, position: number): number {
  return position >= BUTTON_COUNT ? 1 : (buttons >> position) & 1;
}
