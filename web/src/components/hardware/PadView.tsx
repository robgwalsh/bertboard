import { padDie, shiftCells, shiftsSinceStrobe, type PadStage } from "../../views/dies/pad";
import { PAD_PLAN } from "../../views/dies/pad-floorplan";
import type { ChipViewProps } from "./chip-view";
import { DieWithRegisters } from "./DieWithRegisters";

/**
 * A controller's 4021, drawn as its die: its eight parallel inputs, the
 * buttons, load the register while the strobe is high; each read of the
 * port takes bit 0 and shifts the rest down, a 1 coming in at the top.
 */
export function PadView({
  chips,
  pads,
  cycle,
  port,
  partProps,
  hovered,
}: ChipViewProps & { readonly port: 0 | 1 }) {
  const pad = chips.pads[port];
  const shift = pad?.shift ?? 0;
  const shifts = cycle === undefined ? undefined : shiftsSinceStrobe(pads.frame, port, cycle.index);
  const first = shiftCells(shift, shifts)[0];
  const address = port === 0 ? "$4016" : "$4017";
  return (
    <DieWithRegisters<PadStage>
      die={padDie({ shift, held: pads.held[port], shifts, frame: pads.frame, port, cycle })}
      label="The 4021's die: its stages lit where the selected cycle loaded or read them"
      initial="stage0"
      groups={{}}
      more={() => (
        <p className="registers-table__summary">
          The buttons load the register while the strobe is high (it is{" "}
          {pad?.strobe === true ? "high now" : "low now"}). Each read of {address} takes the bit in
          stage 8, through Q8 to D0, and shifts the rest along, the serial input, tied to ground,
          filling in behind them.{" "}
          {shifts === undefined
            ? "There was no strobe this frame before the selected cycle, so which button each stage holds is not known."
            : `${String(shifts)} ${shifts === 1 ? "read" : "reads"} since the strobe, so stage 8 holds ${first?.holds ?? "?"}.`}
        </p>
      )}
      partProps={partProps}
      hovered={hovered}
      plan={PAD_PLAN}
    />
  );
}
