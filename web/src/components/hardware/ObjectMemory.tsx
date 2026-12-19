import { useMemo, useState } from "react";
import type { PpuState } from "../../chip-state";
import type { Rgb } from "../../emulator";
import { bit, dollar } from "../../views/dies/die";
import { drawSprites, spriteAt, spriteSheetSize } from "../../views/dies/patterns";
import { spriteText, sprites, type Sprite } from "../../views/dies/ppu";
import { PixelCanvas } from "./PixelCanvas";

/** What a sprite's clear pixels are drawn as, so each cell shows where it is. */
const CELL_GROUND: Rgb = [24, 32, 29];

/** The sprites in OAM where they are on the picture, those on the beam's line marked, and the one `pointed` at. */
function SpriteMap({
  ppu,
  all,
  tall,
  pointed,
}: {
  readonly ppu: PpuState;
  readonly all: readonly Sprite[];
  readonly tall: boolean;
  readonly pointed: number | undefined;
}) {
  const onLine = new Set(ppu.lineSprites);
  const shown = all.filter((sprite) => !sprite.hidden);
  const about = `${String(shown.length)} of 64 sprites on the picture`;
  const look = (index: number) =>
    [
      "sprite-map__sprite",
      onLine.has(index) && "sprite-map__sprite--line",
      index === pointed && "sprite-map__sprite--pointed",
    ]
      .filter(Boolean)
      .join(" ");
  return (
    <figure className="sprite-map">
      <svg viewBox="0 0 256 240" role="img" aria-label={about}>
        <rect width="256" height="240" className="sprite-map__picture" />
        {shown.map((sprite) => (
          <rect
            key={sprite.index}
            x={sprite.x}
            y={sprite.y + 1}
            width="8"
            height={tall ? 16 : 8}
            className={look(sprite.index)}
          />
        ))}
      </svg>
      <figcaption>{about}</figcaption>
    </figure>
  );
}

interface ObjectMemoryProps {
  readonly ppu: PpuState;
  /** Each sprite's rows as the PPU drew them this frame (the chips' `spritePatterns`). */
  readonly spritePatterns: Uint8Array;
  /** The colour of each of the 64 colour indices. */
  readonly palette: readonly Rgb[];
}

/**
 * Object attribute memory: its 64 sprites in OAM's order, each drawn from
 * the rows the PPU drew it with, in its palette, and where they are on
 * the picture. Pointing at a sprite says what OAM holds for it and marks it
 * on the picture.
 */
export function ObjectMemory({ ppu, spritePatterns, palette }: ObjectMemoryProps) {
  const [pointed, setPointed] = useState<number>();
  const tall = bit(ppu.control, 5);
  const table = bit(ppu.control, 3) ? 1 : 0;
  const all = useMemo(() => sprites(ppu.oam), [ppu.oam]);
  const pixels = useMemo(
    () => drawSprites(all, spritePatterns, ppu.palette, palette, tall, CELL_GROUND),
    [all, spritePatterns, ppu.palette, palette, tall],
  );
  const { width, height } = spriteSheetSize(tall);
  const sprite = pointed === undefined ? undefined : all[pointed];
  const size = tall
    ? "8 × 16 sprites, each a pair of tiles from the table its tile number's bit 0 names"
    : `8 × 8 sprites, tiles from ${dollar(table * 0x1000, 4)}`;
  return (
    <section className="registers-table" aria-label="Object attribute memory">
      <h3 className="registers-table__title">OAM: 64 sprites</h3>
      <div className="oam">
        <figure className={tall ? "oam__sheet oam__sheet--tall" : "oam__sheet"}>
          <PixelCanvas
            width={width}
            height={height}
            pixels={pixels}
            label={`The 64 sprites in OAM: ${size}`}
            onPoint={(at) => {
              setPointed(at && spriteAt(at.x, at.y, tall));
            }}
          />
          <figcaption>{sprite === undefined ? size : spriteText(sprite)}</figcaption>
        </figure>
        <SpriteMap ppu={ppu} all={all} tall={tall} pointed={pointed} />
      </div>
    </section>
  );
}
