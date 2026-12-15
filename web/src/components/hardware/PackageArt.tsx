import { memo } from "react";
import type { ChipPlan, DyedUnit, PlannedChip } from "../../views/dies/chip-plan";
import type { Box } from "../../views/dies/die";
import { PACKAGE, bondWire, chamfered } from "../../views/dies/package";
import { outlineOf, type TracedDie } from "../../views/dies/silicon";
import { notchPath } from "../../views/motherboard";

/** How much of the plastic is left round the cut. */
const RIM = 34;

function inset(box: Box, by: number): Box {
  return { x: box.x + by, y: box.y + by, width: box.width - 2 * by, height: box.height - 2 * by };
}

/** The body's notch, drawn at the size of the opened body. */
function Notch({ body }: { readonly body: Box }) {
  // `notchPath` draws the mainboard's, five units round; this is the same mark on a body so much larger.
  const times = 13;
  const small = { x: 0, y: -5, width: 10, height: 10 };
  return (
    <path
      d={notchPath(small)}
      transform={`translate(${String(body.x)} ${String(body.y + body.height / 2)}) scale(${String(times)})`}
      className="opened__notch"
    />
  );
}

/**
 * The die's metal, each unit's dyed with its colour. The colours are laid
 * down whole, and the bare silicon over them with the metal cut out of it,
 * so that metal changes colour just where its unit ends.
 */
function DyedMetal({
  chip,
  metal,
  units,
}: {
  readonly chip: PlannedChip;
  readonly metal: TracedDie;
  readonly units: readonly DyedUnit[];
}) {
  const bare = `M0 0H${String(metal.width)}V${String(metal.height)}H0Z`;
  return (
    <>
      <rect {...chip.package.die} className="metal" />
      {units.map(({ id, dye, shade, boxes }) => (
        <path key={id} d={outlineOf(boxes)} className={`metal metal--${shade} tone--${dye}`} />
      ))}
      <g transform={chip.placed.transform} fillRule="evenodd">
        <path d={metal.ground + metal.power} className="metal__supply" />
        <path d={bare + metal.ground + metal.power + metal.signal} className="metal__bare" />
      </g>
    </>
  );
}

function Package({
  chip,
  metal,
  units,
}: {
  readonly chip: PlannedChip;
  readonly metal: TracedDie | undefined;
  readonly units: readonly DyedUnit[];
}) {
  const { body, die, pins } = chip.package;
  return (
    <g>
      {pins.map(({ number, pin }) => (
        <rect key={number} {...pin} className="opened__pin" />
      ))}
      <rect {...body} rx={18} className="opened__body" data-zoom-body="" />
      <rect {...inset(body, RIM)} rx={10} className="opened__cut" />
      <Notch body={body} />
      {pins.map((pin) => (
        <path
          key={pin.number}
          d={chamfered(pin.lead)}
          strokeWidth={PACKAGE.leadWidth}
          className="opened__lead"
        />
      ))}
      <rect {...inset(die, -20)} rx={4} className="opened__paddle" />
      {metal === undefined ? (
        <rect {...die} className="metal__bare" />
      ) : (
        <DyedMetal chip={chip} metal={metal} units={units} />
      )}
      {pins.map((pin) => {
        const [from, to] = bondWire(pin);
        return (
          <g key={pin.number} className="opened__wire">
            <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} />
            <circle cx={to.x} cy={to.y} r={5} />
          </g>
        );
      })}
    </g>
  );
}

/**
 * What of an opened chip never changes: the package cut open, its leads and
 * bond wires, and the die with its metal. The metal is tens of thousands of
 * corners, so it is drawn in a layer of its own, once.
 */
export const PackageArt = memo(function PackageArt({
  plan,
  metals,
}: {
  readonly plan: ChipPlan;
  readonly metals: readonly (TracedDie | undefined)[];
}) {
  return plan.chips.map((chip, index) => (
    <Package
      key={String(chip.package.body.x)}
      chip={chip}
      metal={metals[index]}
      units={plan.units}
    />
  ));
});
