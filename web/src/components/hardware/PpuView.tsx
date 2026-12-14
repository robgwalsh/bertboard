import type { PpuState } from "../../chip-state";
import type { Rgb } from "../../emulator";
import { bit, dollar } from "../../views/dies/die";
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
import { ppuLevels } from "../../views/dies/runs";
import type { ChipViewProps } from "./chip-view";
import { OpenedChip } from "./OpenedChip";
import { Registers } from "./Registers";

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

/** The sprites in OAM where they are on the picture, those on the beam's line marked. */
function SpriteMap({ ppu }: { readonly ppu: PpuState }) {
  const onLine = new Set(ppu.lineSprites);
  const height = bit(ppu.control, 5) ? 16 : 8;
  const shown = sprites(ppu.oam).filter((sprite) => !sprite.hidden);
  const about = `${String(shown.length)} of 64 sprites on the picture`;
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
            height={height}
            className={
              onLine.has(sprite.index)
                ? "sprite-map__sprite sprite-map__sprite--line"
                : "sprite-map__sprite"
            }
          />
        ))}
      </svg>
      <figcaption>{about}</figcaption>
    </figure>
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
    <section aria-label="Palette RAM">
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

/** Inside the 2C02, its package cut open on its die: its register port, scroll registers, pipelines and memories. */
export function PpuView({ snapshot, traffic, chips, cycle, inspector, tips }: ChipViewProps) {
  const ppu = chips.ppu;
  const groups = ppuGroups(ppu);
  const scanline = cycle?.scanline ?? ppu.scanline;
  const dot = cycle?.dot ?? ppu.dot;
  const rendering = cycle?.rendering ?? (ppu.mask & 0x18) !== 0;
  return (
    <OpenedChip<PpuBlock>
      levels={cycle && [ppuLevels(cycle)]}
      die={ppuDie({ snapshot, traffic, cycle, ppu })}
      label="The 2C02's die: each unit lit where the beam and the selected cycle had it at work"
      details={(unit, only) => {
        switch (unit) {
          case "port":
          case "scroll":
            return <Registers group={groups[unit]} only={only} />;
          case "oam":
            return <SpriteMap ppu={ppu} />;
          case "palette":
            return <PaletteSwatches ppu={ppu} colours={inspector.palette} />;
          case "video":
            return (
              <div className="beam-row">
                <BeamDiagram scanline={scanline} dot={dot} />
                <p className="beam-row__text">
                  Line {scanline}, dot {dot}.{" "}
                  {phaseText(beamPhase(scanline, dot, rendering), scanline)}
                </p>
              </div>
            );
          default:
            return null;
        }
      }}
      tips={tips}
      plan={PPU_PLAN}
    />
  );
}
