import { useMemo, useState } from "react";
import { dollar } from "../../views/dies/die";
import {
  RAM_SIZE,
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
import { DieWithRegisters } from "./DieWithRegisters";
import { PixelCanvas } from "./PixelCanvas";

/** Bytes a row of the grid: 2 KiB as 64 × 32. */
const GRID_WIDTH = 64;
const GRID_HEIGHT = RAM_SIZE / GRID_WIDTH;

/** Brightness for a count of accesses: any at all shows, and it saturates at 32. */
function level(count: number): number {
  return count === 0 ? 0 : Math.min(1, 0.35 + Math.log2(count) / 8);
}

/** The grid: a pixel per byte, green as bright as its reads, amber as bright as its writes. */
function drawUse(use: RamUse): Uint8ClampedArray<ArrayBuffer> {
  const rgba = new Uint8ClampedArray(RAM_SIZE * 4);
  for (let byte = 0; byte < RAM_SIZE; byte++) {
    const read = level(use.reads[byte] ?? 0);
    const write = level(use.writes[byte] ?? 0);
    const offset = byte * 4;
    rgba[offset] = 14 + 241 * write;
    rgba[offset + 1] = 20 + 200 * Math.max(read, write * 0.7);
    rgba[offset + 2] = 18 + 112 * read;
    rgba[offset + 3] = 255;
  }
  return rgba;
}

/** A region of RAM as rows of 16 bytes, the stack pointer marked. */
function HexDump({
  ram,
  start,
  length,
  mark,
  name,
}: {
  readonly ram: Uint8Array;
  readonly start: number;
  readonly length: number;
  readonly mark: number | undefined;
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

/** Work RAM: its die, a band of the array to a page; beside it each byte's use this frame, and the bytes themselves. */
export function MemoryView({
  snapshot,
  chips,
  cycle,
  inspector,
  partProps,
  hovered,
}: ChipViewProps) {
  const use = useMemo(() => ramUse(snapshot), [snapshot]);
  const picture = useMemo(() => drawUse(use), [use]);
  const [pointed, setPointed] = useState<number>();
  const stackTop = 0x100 + chips.cpu.s;
  const name = (addr: number) => inspector.placeName({ addr, romOffset: undefined });
  const pointedName = pointed === undefined ? undefined : name(pointed);
  return (
    <DieWithRegisters<MemoryBlock>
      die={memoryDie(snapshot, cycle, use, chips.cpu.s)}
      label="Work RAM's die: each page of its array lit where the selected cycle reached it"
      initial="page0"
      groups={{}}
      lead={
        <figure className="ram-grid">
          <PixelCanvas
            width={GRID_WIDTH}
            height={GRID_HEIGHT}
            pixels={picture}
            label="Each byte of work RAM, by its reads (green) and writes (amber) this frame"
            className="ram-grid__canvas"
            onPoint={(pixel) => {
              setPointed(pixel === undefined ? undefined : pixel.y * GRID_WIDTH + pixel.x);
            }}
          />
          <figcaption>
            {pointed === undefined
              ? "Each pixel is a byte, 64 to a row: green where the frame read it, amber where it wrote."
              : `${dollar(pointed, 4)}${pointedName === undefined ? "" : ` ${pointedName}`} = ${dollar(chips.ram[pointed] ?? 0, 2)} · ${String(use.reads[pointed] ?? 0)} reads, ${String(use.writes[pointed] ?? 0)} writes`}
          </figcaption>
        </figure>
      }
      more={(focused) => (
        <HexDump
          ram={chips.ram}
          start={pageStart(focused)}
          length={0x100}
          mark={focused === "page1" ? stackTop : undefined}
          name={name}
        />
      )}
      partProps={partProps}
      hovered={hovered}
      plan={SRAM_PLAN}
    />
  );
}
