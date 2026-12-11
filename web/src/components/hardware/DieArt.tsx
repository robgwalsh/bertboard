import { memo } from "react";
import {
  bondWire,
  padLabel,
  type DieRegion,
  type FloorPlan,
  type Pad,
} from "../../views/dies/floorplan";

function BondPad({ pad, plan }: { readonly pad: Pad; readonly plan: FloorPlan }) {
  const size = plan.padSize;
  const board = plan.board === true;
  const label = padLabel(pad, size, board);
  return (
    <g className="die-art__bond">
      {!board && <path d={bondWire(pad, size)} className="die-art__wire" />}
      <rect
        x={pad.x - size / 2}
        y={pad.y - size / 2}
        width={size}
        height={size}
        rx={2}
        className={board ? "die-art__finger" : "die-art__pad"}
      />
      {!board && (
        <circle cx={pad.x} cy={pad.y} r={Math.min(4, size / 5)} className="die-art__ball" />
      )}
      <text
        x={label.x}
        y={label.y}
        transform={
          label.down === true ? `rotate(90 ${String(label.x)} ${String(label.y)})` : undefined
        }
        className={`die-art__pin die-art__pin--${label.anchor}`}
      >
        {pad.name}
      </text>
    </g>
  );
}

/** A region's name: across its top left, or up its middle if it is tall and thin. */
function RegionName({ region }: { readonly region: DieRegion }) {
  const middleX = region.x + region.width / 2;
  const middleY = region.y + region.height / 2;
  return region.vertical === true ? (
    <text
      x={middleX + 3}
      y={middleY}
      transform={`rotate(-90 ${String(middleX + 3)} ${String(middleY)})`}
      className="die-art__name die-art__name--middle"
    >
      {region.label}
    </text>
  ) : (
    <text x={region.x + 6} y={region.y + 13} className="die-art__name">
      {region.label}
    </text>
  );
}

/**
 * What a die drawn as its floor plan shows under its units: the silicon,
 * its bond pads and wires, the circuits the view does not explain, the
 * large areas that hold several units, and the textures of its arrays and
 * logic, which show through the units drawn over them. A plan never
 * changes, so it is drawn once.
 */
export const DieArt = memo(function DieArt({ plan }: { readonly plan: FloorPlan }) {
  return (
    <g aria-hidden="true">
      {plan.dies.map((die) => (
        <rect
          key={`${String(die.x)},${String(die.y)}`}
          {...die}
          rx={4}
          className={plan.board === true ? "die-art__die die-art__die--board" : "die-art__die"}
        />
      ))}
      {plan.pads.map((pad) => (
        <BondPad key={`${String(pad.x)},${String(pad.y)}`} pad={pad} plan={plan} />
      ))}
      {plan.buses.map((bus) => (
        <path key={bus} d={bus} className="die-art__bus" />
      ))}
      {plan.outlines.map((outline) => (
        <g key={outline.label}>
          <rect {...outline} rx={4} className="die-art__core" />
          <text
            x={outline.x + outline.width - 10}
            y={outline.y + outline.height - 10}
            className="die-art__core-name"
          >
            {outline.label}
          </text>
        </g>
      ))}
      {plan.marks.map((mark) => (
        <text
          key={mark.label}
          x={mark.x}
          y={mark.y}
          className={`die-art__pin die-art__pin--${mark.anchor ?? "start"}`}
        >
          {mark.label}
        </text>
      ))}
      {plan.regions.map((region) => (
        <g
          key={`${region.label}@${String(region.x)},${String(region.y)}`}
          className="die-art__region"
        >
          <rect x={region.x} y={region.y} width={region.width} height={region.height} rx={2} />
          <RegionName region={region} />
        </g>
      ))}
      {plan.textures.map((texture) => (
        <path key={texture.path} d={texture.path} className={`die-art__${texture.kind}`} />
      ))}
    </g>
  );
});

/**
 * The parts inside a die's units, outlined and named over them: drawn
 * after the units, and deaf to the pointer, so a unit is still one thing
 * to point at and open.
 */
export const DieParts = memo(function DieParts({ plan }: { readonly plan: FloorPlan }) {
  return (
    <g aria-hidden="true" className="die-art__parts">
      {plan.parts.map((part) => (
        <g key={`${part.label}@${String(part.x)},${String(part.y)}`} className="die-art__part">
          <rect {...part} rx={2} />
          <RegionName region={part} />
        </g>
      ))}
    </g>
  );
});
