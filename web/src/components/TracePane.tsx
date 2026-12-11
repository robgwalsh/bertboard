import type { FrameSnapshot } from "../emulator";
import type { FrameSummary } from "../trace/categories";
import { flagString, type Registers } from "../trace/events";
import { hex } from "../views/terminal-model";
import { BusTape } from "./BusTape";
import { ScrubBar } from "./ScrubBar";

interface TracePaneProps {
  readonly snapshot: FrameSnapshot;
  readonly summary: FrameSummary;
  /** The selected event, or the newest while running. */
  readonly current: number;
  /** The registers at the instruction that event belongs to, if it belongs to one. */
  readonly registers: Registers | undefined;
  readonly paused: boolean;
  readonly onSelect: (index: number) => void;
}

/**
 * The machine beside the source (view 09, the Source-Linked Terminal): the
 * registers and a tape of every bus cycle, following the selected cycle.
 */
export function TracePane({
  snapshot,
  summary,
  current,
  registers,
  paused,
  onSelect,
}: TracePaneProps) {
  const { events } = snapshot;
  return (
    <div className="trace" aria-label="Trace">
      <p className="trace__hint">
        {paused
          ? "Paused: pick a cycle on the tape or the strip, or a line number in the source."
          : "Running: the tape follows the end of each frame. Pause to explore it."}
      </p>
      <dl className="registers" aria-label="Registers at the selected cycle">
        {registers !== undefined && (
          <>
            <Register name="PC" value={hex(registers.pc, 4)} />
            <Register name="A" value={hex(registers.a, 2)} />
            <Register name="X" value={hex(registers.x, 2)} />
            <Register name="Y" value={hex(registers.y, 2)} />
            <Register name="S" value={hex(registers.s, 2)} />
            <Register name="P" value={flagString(registers.p)} />
          </>
        )}
        <Register name="Line" value={String(events.scanlines[current] ?? 0)} beam />
        <Register name="Dot" value={String(events.dots[current] ?? 0)} beam />
      </dl>
      <BusTape
        events={events}
        summary={summary}
        current={current}
        following={!paused}
        onSelect={onSelect}
      />
      <ScrubBar summary={summary} current={current} onSelect={onSelect} />
    </div>
  );
}

function Register({
  name,
  value,
  beam = false,
}: {
  readonly name: string;
  readonly value: string;
  readonly beam?: boolean;
}) {
  return (
    <div className={beam ? "register register--beam" : "register"}>
      <dt>{name}</dt>
      <dd>{value}</dd>
    </div>
  );
}
