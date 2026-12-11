import { useState, type ReactNode } from "react";
import type { Die, DieBlock, RegisterGroup } from "../../views/dies/die";
import type { FloorPlan } from "../../views/dies/floorplan";
import type { ZoomStart } from "../../views/hardware-zoom";
import { FIT, type View } from "../../views/pan-zoom";
import { ChipSplit } from "./ChipSplit";
import { DieView } from "./DieView";
import { RegisterTable } from "./RegisterTable";
import { ZoomControls } from "./use-pan-zoom";
import type { PartProps } from "./use-part-tooltip";

interface DieWithRegistersProps<Id extends string> {
  readonly die: Die<Id>;
  readonly label: string;
  /** The block whose registers show first. */
  readonly initial: Id;
  /** The register table of each block, if it has one. */
  readonly groups: Partial<Record<Id, RegisterGroup>>;
  /** What the tables' column shows first, whichever block is focused. */
  readonly lead?: ReactNode;
  /** Anything more to show for the focused block, under its table. */
  readonly more?: (focused: Id) => ReactNode;
  /** Opens a block that opens a view of its own. */
  readonly onZoom?: (block: DieBlock<Id>, start: ZoomStart) => void;
  readonly partProps: PartProps;
  readonly hovered: string | undefined;
  /** The die's floor plan, if it is drawn as one. */
  readonly plan?: FloorPlan;
}

/** A chip's blocks, and beside them the registers of the one opened last. */
export function DieWithRegisters<Id extends string>({
  die,
  label,
  initial,
  groups,
  lead,
  more,
  onZoom,
  partProps,
  hovered,
  plan,
}: DieWithRegistersProps<Id>) {
  const [focused, setFocused] = useState<Id>(initial);
  const [view, setView] = useState<View>(FIT);
  const group = groups[focused];
  return (
    <ChipSplit
      drawing={
        <>
          <DieView
            die={die}
            label={label}
            focused={focused}
            onOpen={(block, start) => {
              if (block.opens) {
                onZoom?.(block, start);
              } else {
                setFocused(block.id);
              }
            }}
            partProps={partProps}
            hovered={hovered}
            plan={plan}
            view={view}
            onView={setView}
          />
          <ZoomControls view={view} onView={setView} />
        </>
      }
      detail={
        <div className="chip-detail">
          {lead}
          {group !== undefined && <RegisterTable group={group} />}
          {more?.(focused)}
        </div>
      }
    />
  );
}
