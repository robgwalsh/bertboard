import { STAGES, padDie, shiftCells, shiftsSinceStrobe, type PadStage } from "../../views/dies/pad";
import { row } from "../../views/dies/die";
import { PAD_PLAN } from "../../views/dies/pad-floorplan";
import type { ChipViewProps } from "./chip-view";
import { OpenedDie } from "./OpenedDie";
import { Registers } from "./Registers";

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
  tips,
}: ChipViewProps & { readonly port: 0 | 1 }) {
  const pad = chips.pads[port];
  const shift = pad?.shift ?? 0;
  const shifts = cycle === undefined ? undefined : shiftsSinceStrobe(pads.frame, port, cycle.index);
  const cells = shiftCells(shift, shifts);
  return (
    <OpenedDie<PadStage>
      die={padDie({ shift, held: pads.held[port], shifts, frame: pads.frame, port, cycle })}
      label="The 4021's die: its stages lit where the selected cycle loaded or read them"
      details={(stage) => {
        const cell = cells[STAGES.indexOf(stage)];
        return (
          cell && (
            <Registers
              group={{
                title: "Stage",
                rows: [
                  row(
                    undefined,
                    "Holds",
                    String(cell.bit),
                    [],
                    cell.holds === "?"
                      ? "which button it is, is not known"
                      : `button: ${cell.holds}`,
                  ),
                ],
              }}
            />
          )
        );
      }}
      tips={tips}
      plan={PAD_PLAN}
    />
  );
}
