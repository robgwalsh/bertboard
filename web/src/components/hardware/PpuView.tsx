import type { PpuState } from "../../chip-state";
import type { Rgb } from "../../emulator";
import { dollar } from "../../views/dies/die";
import { PPU_PLAN } from "../../views/dies/ppu-floorplan";
import {
  PRE_RENDER_LINE,
  VBLANK_LINE,
  beamPhase,
  phaseText,
  ppuDie,
  ppuGroups,
  sprites,
  type PpuBlock,
} from "../../views/dies/ppu";
import type { ChipViewProps } from "./chip-view";
import { DieWithRegisters } from "./DieWithRegisters";

const DOTS = 341;
const LINES = 262;

/** A frame as 341 dots by 262 lines, with the beam marked where the selected cycle left it. */
function BeamDiagram({ scanline, dot }: { readonly scanline: number; readonly dot: number }) {
  return (
    <svg
      viewBox={`0 0 ${String(DOTS)} ${String(LINES)}`}
      role="img"
      aria-label={`The beam at line ${String(scanline)}, dot ${String(dot)}`}
      className="beam"
    >
      <rect x="0" y="0" width={DOTS} height={LINES} className="beam__frame" />
      <rect x="1" y="0" width="256" height="240" className="beam__visible" />
      <rect
        x="0"
        y={VBLANK_LINE}
        width={DOTS}
        height={PRE_RENDER_LINE - VBLANK_LINE}
        className="beam__vblank"
      />
      <text x="128" y="124" textAnchor="middle" className="beam__label">
        picture
      </text>
      <text x="170" y="254" textAnchor="middle" className="beam__label">
        vertical blank
      </text>
      <line x1={dot} y1="0" x2={dot} y2={LINES} className="beam__cross" />
      <line x1="0" y1={scanline} x2={DOTS} y2={scanline} className="beam__cross" />
      <circle cx={dot} cy={scanline} r="5" className="beam__spot" />
    </svg>
  );
}

const FLAGS = (sprite: ReturnType<typeof sprites>[number]): string =>
  [sprite.behind && "behind", sprite.flipX && "flip X", sprite.flipY && "flip Y"]
    .filter((flag) => flag !== false)
    .join(", ");

/** OAM's 64 sprites, those on the beam's line marked, those parked off screen dimmed. */
function SpriteTable({ ppu }: { readonly ppu: PpuState }) {
  const onLine = new Set(ppu.lineSprites);
  return (
    <section className="registers-table" aria-label="OAM">
      <h3 className="registers-table__title">OAM: 64 sprites</h3>
      <p className="registers-table__summary">
        Each sprite is four bytes: Y (one less than its top line), tile, attributes and X. Sprites
        with Y of $EF or more are below the picture, which is how games hide them.
      </p>
      <table className="sprite-table">
        <thead>
          <tr>
            <th scope="col">#</th>
            <th scope="col">Y</th>
            <th scope="col">Tile</th>
            <th scope="col">X</th>
            <th scope="col">Palette</th>
            <th scope="col">Flags</th>
          </tr>
        </thead>
        <tbody>
          {sprites(ppu.oam).map((sprite) => (
            <tr
              key={sprite.index}
              className={[
                sprite.hidden && "sprite-table--hidden",
                onLine.has(sprite.index) && "sprite-table--line",
              ]
                .filter((name) => name !== false)
                .join(" ")}
            >
              <th scope="row">{sprite.index}</th>
              <td>{sprite.y}</td>
              <td>{dollar(sprite.tile, 2)}</td>
              <td>{sprite.x}</td>
              <td>{4 + sprite.palette}</td>
              <td>{FLAGS(sprite)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/** Palette RAM as swatches: four background palettes, then four sprite palettes. */
function PaletteSwatches({
  ppu,
  colours,
}: {
  readonly ppu: PpuState;
  readonly colours: readonly Rgb[];
}) {
  return (
    <section className="registers-table" aria-label="Palette RAM">
      <h3 className="registers-table__title">Palette RAM, $3F00–$3F1F</h3>
      <p className="registers-table__summary">
        Entry 0 of palette 0 is the backdrop, drawn wherever nothing opaque is. Entry 0 of the other
        palettes is never drawn: their colour 0 is transparent.
      </p>
      <div className="palettes">
        {[0, 1, 2, 3, 4, 5, 6, 7].map((palette) => (
          <div key={palette} className="palettes__palette">
            <span className="palettes__name">
              {palette < 4 ? `BG ${String(palette)}` : `SP ${String(palette - 4)}`}
            </span>
            {[0, 1, 2, 3].map((entry) => {
              const index = (ppu.palette[palette * 4 + entry] ?? 0) & 0x3f;
              const [red, green, blue] = colours[index] ?? [0, 0, 0];
              return (
                <span
                  key={entry}
                  className="palettes__swatch"
                  style={{ background: `rgb(${String(red)} ${String(green)} ${String(blue)})` }}
                  title={`${dollar(0x3f00 + palette * 4 + entry, 4)}: colour ${dollar(index, 2)}`}
                >
                  {dollar(index, 2)}
                </span>
              );
            })}
          </div>
        ))}
      </div>
    </section>
  );
}

/** Inside the 2C02: its register port, scroll registers, pipelines and memories. */
export function PpuView({
  snapshot,
  traffic,
  chips,
  cycle,
  inspector,
  partProps,
  hovered,
}: ChipViewProps) {
  const ppu = chips.ppu;
  const scanline = cycle?.scanline ?? ppu.scanline;
  const dot = cycle?.dot ?? ppu.dot;
  const rendering = cycle?.rendering ?? (ppu.mask & 0x18) !== 0;
  return (
    <DieWithRegisters<PpuBlock>
      die={ppuDie({ snapshot, traffic, cycle, ppu })}
      label="The 2C02's die: each unit lit where the beam and the selected cycle had it at work"
      initial="port"
      groups={ppuGroups(ppu)}
      lead={
        <div className="beam-row">
          <BeamDiagram scanline={scanline} dot={dot} />
          <p className="beam-row__text">
            Line {scanline}, dot {dot}. {phaseText(beamPhase(scanline, dot, rendering), scanline)}
          </p>
        </div>
      }
      more={(focused) =>
        focused === "oam" ? (
          <SpriteTable ppu={ppu} />
        ) : focused === "palette" ? (
          <PaletteSwatches ppu={ppu} colours={inspector.palette} />
        ) : null
      }
      partProps={partProps}
      hovered={hovered}
      plan={PPU_PLAN}
    />
  );
}
