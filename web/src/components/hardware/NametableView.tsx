import { useMemo, useState } from "react";
import { bit, dollar } from "../../views/dies/die";
import { mirroringText, screenSlots } from "../../views/dies/cartridge";
import {
  SCREEN_HEIGHT,
  SCREEN_WIDTH,
  attributePalette,
  drawNametables,
} from "../../views/dies/patterns";
import { scrollOrigin } from "../../views/dies/ppu";
import { SRAM_PLAN } from "../../views/dies/sram-floorplan";
import { vramDie, type VramBlock } from "../../views/dies/vram";
import type { ChipViewProps } from "./chip-view";
import { DieWithRegisters } from "./DieWithRegisters";
import { PixelCanvas } from "./PixelCanvas";

const PLANE_WIDTH = SCREEN_WIDTH * 2;
const PLANE_HEIGHT = SCREEN_HEIGHT * 2;

/** The cell of the plane under a pixel: its nametable, column and row, and its address. */
function cellAt(x: number, y: number) {
  const nametable = (x >= SCREEN_WIDTH ? 1 : 0) + (y >= SCREEN_HEIGHT ? 2 : 0);
  const column = (x % SCREEN_WIDTH) >> 3;
  const row = (y % SCREEN_HEIGHT) >> 3;
  return { nametable, column, row, addr: 0x2000 + nametable * 0x400 + row * 32 + column };
}

/**
 * The picture's rectangle on the plane, from the scroll in `t` and `x`, cut
 * where it wraps round the plane's edges.
 */
function viewport(originX: number, originY: number) {
  const pieces = [];
  for (const dx of [0, -PLANE_WIDTH]) {
    for (const dy of [0, -PLANE_HEIGHT]) {
      const x = originX + dx;
      const y = originY + dy;
      if (x < PLANE_WIDTH && x + SCREEN_WIDTH > 0 && y < PLANE_HEIGHT && y + SCREEN_HEIGHT > 0) {
        pieces.push({ x, y });
      }
    }
  }
  return pieces;
}

/** The four nametables as the PPU would draw them, the scroll, and those showing `focused`. */
function Nametables({
  chips,
  inspector,
  focused,
}: Pick<ChipViewProps, "chips" | "inspector"> & { readonly focused: VramBlock }) {
  const { nametables, patterns, ppu, mapper } = chips;
  const table = bit(ppu.control, 4) ? 1 : 0;
  const picture = useMemo(
    () => drawNametables(nametables, patterns, table, ppu.palette, inspector.palette),
    [nametables, patterns, table, ppu.palette, inspector.palette],
  );
  const [pointed, setPointed] = useState<{ readonly x: number; readonly y: number }>();
  const slots = screenSlots(mapper.pages);
  const origin = scrollOrigin(ppu.t, ppu.fineX);
  const describe = () => {
    if (pointed === undefined) {
      return "Point at a tile to see where it comes from.";
    }
    const cell = cellAt(pointed.x, pointed.y);
    const offset = cell.nametable * 0x400;
    const tile = nametables[offset + cell.row * 32 + cell.column] ?? 0;
    const palette = attributePalette(
      nametables.subarray(offset, offset + 0x400),
      cell.column,
      cell.row,
    );
    const writer = inspector.vramWriter(cell.addr);
    const by =
      writer === undefined
        ? "not written through $2007 since power-on"
        : `written by ${inspector.placeName(writer) ?? dollar(writer.addr, 4)}`;
    return `${dollar(cell.addr, 4)} (screen ${slots[cell.nametable] ?? "?"}, column ${String(cell.column)}, row ${String(cell.row)}): tile ${dollar(tile, 2)}, palette ${String(palette)}, ${by}.`;
  };
  const focusedSlot = focused === "screen-a" ? "A" : "B";
  return (
    <section className="registers-table" aria-label="Nametables">
      <h3 className="registers-table__title">Nametables, $2000–$2FFF</h3>
      <p className="registers-table__summary">
        The console has 2 KiB of video RAM: two screens of 32 × 30 tiles and their attributes. The
        PPU addresses four, and the cartridge decides which screen each shows:{" "}
        {mirroringText(mapper.mirroring)}. The outline is the picture&apos;s top left, from the
        scroll in t and x.
      </p>
      <figure className="nametables">
        <div className="nametables__plane">
          <PixelCanvas
            width={PLANE_WIDTH}
            height={PLANE_HEIGHT}
            pixels={picture}
            label={`The four nametables, drawn with background tiles from ${table === 1 ? "$1000" : "$0000"}`}
            onPoint={setPointed}
          />
          <svg
            viewBox={`0 0 ${String(PLANE_WIDTH)} ${String(PLANE_HEIGHT)}`}
            className="nametables__overlay"
            aria-hidden="true"
          >
            <line
              x1={SCREEN_WIDTH}
              y1="0"
              x2={SCREEN_WIDTH}
              y2={PLANE_HEIGHT}
              className="nametables__seam"
            />
            <line
              x1="0"
              y1={SCREEN_HEIGHT}
              x2={PLANE_WIDTH}
              y2={SCREEN_HEIGHT}
              className="nametables__seam"
            />
            {slots.map((slot, index) =>
              slot === focusedSlot ? (
                <rect
                  key={`focus ${String(index)}`}
                  x={(index & 1) * SCREEN_WIDTH + 2}
                  y={(index >> 1) * SCREEN_HEIGHT + 2}
                  width={SCREEN_WIDTH - 4}
                  height={SCREEN_HEIGHT - 4}
                  className="nametables__focus"
                />
              ) : null,
            )}
            {slots.map((slot, index) => (
              <text
                key={dollar(0x2000 + index * 0x400, 4)}
                x={(index & 1) * SCREEN_WIDTH + 8}
                y={(index >> 1) * SCREEN_HEIGHT + 18}
                className="nametables__slot"
              >
                {dollar(0x2000 + index * 0x400, 4)} · {slot}
              </text>
            ))}
            {viewport(origin.x, origin.y).map((piece) => (
              <rect
                key={`${String(piece.x)},${String(piece.y)}`}
                x={piece.x}
                y={piece.y}
                width={SCREEN_WIDTH}
                height={SCREEN_HEIGHT}
                className="nametables__scroll"
              />
            ))}
          </svg>
        </div>
        <figcaption>{describe()}</figcaption>
      </figure>
    </section>
  );
}

/** Video RAM: its die, a screen to each half, and the four nametables as the PPU would draw them. */
export function NametableView({
  snapshot,
  chips,
  cycle,
  inspector,
  partProps,
  hovered,
}: ChipViewProps) {
  return (
    <DieWithRegisters<VramBlock>
      die={vramDie({ snapshot, cycle, v: chips.ppu.v, pages: chips.mapper.pages })}
      label="Video RAM's die: each screen lit where the selected cycle reached it"
      initial="screen-a"
      groups={{}}
      more={(focused) => <Nametables chips={chips} inspector={inspector} focused={focused} />}
      partProps={partProps}
      hovered={hovered}
      plan={SRAM_PLAN}
    />
  );
}
