import type { ReactNode } from "react";
import type { ChipPlan, Work } from "../../views/dies/chip-plan";
import type { Die } from "../../views/dies/die";
import type { Levels } from "../../views/dies/runs";
import { ChipDrawing, PART } from "./ChipDrawing";
import { LiveDetails, unitKey } from "./LiveDetails";
import { CHIP_FURTHEST, useOpenedView } from "./use-opened-view";
import { ZoomControls } from "./use-pan-zoom";
import type { PartTooltip } from "./use-part-tooltip";

interface OpenedChipProps<Id extends string> {
  readonly plan: ChipPlan;
  readonly die: Die<Id>;
  readonly label: string;
  /**
   * What the drawer shows of a unit besides its explanation: its registers,
   * all of them, or for one of its parts `only` those the part holds.
   */
  readonly details: (unit: Id, only?: readonly string[]) => ReactNode;
  /** What the selected cycle put on each chip's pins, where it is known. */
  readonly levels?: readonly Levels[] | undefined;
  readonly tips: PartTooltip;
}

/** What each colour of the units' metal means. */
function ColourKey({ works }: { readonly works: readonly Work[] }) {
  return (
    <ul aria-label="What the colours mean" className="colour-key">
      {works.map(({ dye, name }) => (
        <li key={dye} className={`tone--${dye}`}>
          {name}
        </li>
      ))}
    </ul>
  );
}

/** A chip opened, each of its pieces explained by a drawer, with its registers. */
export function OpenedChip<Id extends string>({
  plan,
  die,
  label,
  details,
  levels,
  tips,
}: OpenedChipProps<Id>) {
  const opened = useOpenedView(plan);
  const detailsOf = (key: string) => {
    const part = plan.parts.find(({ id }) => PART + id === key);
    const unit = die.blocks.find(({ id }) => id === part?.unit || unitKey(id) === key);
    if (unit === undefined || part?.shows.length === 0) {
      return null;
    }
    return details(unit.id, part?.shows);
  };
  return (
    <div className="chip-drawing">
      <ChipDrawing
        plan={plan}
        die={die}
        label={label}
        levels={levels}
        opened={opened}
        tips={tips}
      />
      <ZoomControls
        view={opened.view}
        onView={opened.onView}
        furthest={CHIP_FURTHEST}
        closeUp={{ name: "the die", shown: opened.home, show: opened.goHome }}
      />
      <LiveDetails tips={tips} details={detailsOf} resting={<ColourKey works={plan.works} />} />
    </div>
  );
}
