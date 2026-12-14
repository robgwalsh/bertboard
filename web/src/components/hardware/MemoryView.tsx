import { useMemo, type CSSProperties } from "react";
import { dollar } from "../../views/dies/die";
import {
  hexRows,
  memoryDie,
  pageStart,
  ramUse,
  type MemoryBlock,
  type RamUse,
} from "../../views/dies/memory";
import { SRAM_PLAN } from "../../views/dies/sram-floorplan";
import { hex } from "../../views/terminal-model";
import type { ChipViewProps } from "./chip-view";
import { OpenedDie } from "./OpenedDie";

/** Brightness for a count of accesses: any at all shows, and it saturates at 32. */
function level(count: number): number {
  return count === 0 ? 0 : Math.min(1, 0.35 + Math.log2(count) / 8);
}

/** A region of RAM as rows of 16 bytes, each green as bright as the frame's reads of it and amber as bright as its writes, the stack pointer marked. */
function HexDump({
  ram,
  start,
  length,
  mark,
  use,
  name,
}: {
  readonly ram: Uint8Array;
  readonly start: number;
  readonly length: number;
  readonly mark: number | undefined;
  readonly use: RamUse;
  readonly name: (addr: number) => string | undefined;
}) {
  return (
    <table className="hex-dump" aria-label={`${dollar(start, 4)}–${dollar(start + length - 1, 4)}`}>
      <tbody>
        {hexRows(ram, start, length).map((line) => (
          <tr key={line.address}>
            <th scope="row">{dollar(line.address, 4)}</th>
            {line.bytes.map((byte, column) => {
              const addr = line.address + column;
              const label = name(addr);
              return (
                <td
                  key={addr}
                  className={addr === mark ? "hex-dump--mark" : undefined}
                  style={
                    {
                      "--read": level(use.reads[addr] ?? 0),
                      "--write": level(use.writes[addr] ?? 0),
                    } as CSSProperties
                  }
                  title={label === undefined ? dollar(addr, 4) : `${dollar(addr, 4)} ${label}`}
                >
                  {hex(byte, 2)}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Work RAM: its die, a band of the array to a page, whose bytes its drawer shows with their use this frame. */
export function MemoryView({ snapshot, chips, cycle, inspector, tips }: ChipViewProps) {
  const use = useMemo(() => ramUse(snapshot), [snapshot]);
  const stackTop = 0x100 + chips.cpu.s;
  const name = (addr: number) => inspector.placeName({ addr, romOffset: undefined });
  return (
    <OpenedDie<MemoryBlock>
      die={memoryDie(snapshot, cycle, use, chips.cpu.s)}
      label="Work RAM's die: each page of its array lit where the selected cycle reached it"
      details={(focused) => (
        <HexDump
          ram={chips.ram}
          start={pageStart(focused)}
          length={0x100}
          mark={focused === "page1" ? stackTop : undefined}
          use={use}
          name={name}
        />
      )}
      tips={tips}
      plan={SRAM_PLAN}
    />
  );
}
