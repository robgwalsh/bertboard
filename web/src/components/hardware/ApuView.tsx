import { apuDie, apuGroups, type ApuBlock } from "../../views/dies/apu";
import { APU_PLAN } from "../../views/dies/apu-floorplan";
import type { ChipViewProps } from "./chip-view";
import { DieWithRegisters } from "./DieWithRegisters";

/** Inside the APU, drawn as its corner of the 2A03's die: its five channels, the frame counter and the length counters, `initial` open first. */
export function ApuView({
  snapshot,
  chips,
  cycle,
  partProps,
  hovered,
  initial,
}: ChipViewProps & { readonly initial: ApuBlock }) {
  return (
    <DieWithRegisters<ApuBlock>
      die={apuDie({ snapshot, cycle, apu: chips.apu })}
      label="The APU's corner of the 2A03's die: each unit lit where the selected cycle wrote to it"
      initial={initial}
      groups={apuGroups(chips.apu)}
      partProps={partProps}
      hovered={hovered}
      plan={APU_PLAN}
    />
  );
}
