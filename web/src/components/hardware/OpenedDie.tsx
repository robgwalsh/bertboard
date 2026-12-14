import { useState, type ReactNode } from "react";
import type { Die } from "../../views/dies/die";
import type { FloorPlan } from "../../views/dies/floorplan";
import { FIT, type View } from "../../views/pan-zoom";
import { DieView } from "./DieView";
import { LiveDetails, unitKey } from "./LiveDetails";
import { ZoomControls } from "./use-pan-zoom";
import type { PartTooltip } from "./use-part-tooltip";

interface OpenedDieProps<Id extends string> {
  readonly die: Die<Id>;
  readonly label: string;
  /** What the drawer shows of a block besides its explanation: its registers, or a picture of what it holds. */
  readonly details: (block: Id) => ReactNode;
  readonly plan: FloorPlan;
  readonly tips: PartTooltip;
}

/** A part opened and drawn as its die's floor plan, each block explained by a drawer. */
export function OpenedDie<Id extends string>({
  die,
  label,
  details,
  plan,
  tips,
}: OpenedDieProps<Id>) {
  const [view, setView] = useState<View>(FIT);
  return (
    <div className="chip-drawing">
      <DieView die={die} label={label} plan={plan} view={view} onView={setView} tips={tips} />
      <ZoomControls view={view} onView={setView} />
      <LiveDetails
        tips={tips}
        details={(key) => {
          const block = die.blocks.find(({ id }) => unitKey(id) === key);
          return block && details(block.id);
        }}
      />
    </div>
  );
}
