import { cpuDie, cpuGroups, type CpuBlock } from "../../views/dies/cpu";
import { CPU_PLAN } from "../../views/dies/cpu-floorplan";
import { cpuLevels } from "../../views/dies/runs";
import type { ChipViewProps } from "./chip-view";
import { OpenedChip } from "./OpenedChip";
import { Registers } from "./Registers";

/**
 * Inside the 2A03: its package cut open on its die, with the 6502's units, the APU's,
 * which is on the same die, the DMA units and the ports.
 */
export function CpuView({ snapshot, chips, cycle, inspector, tips }: ChipViewProps) {
  const input = { snapshot, cycle, chips, opcodes: inspector.opcodes };
  const groups = cpuGroups(input, inspector.placeName);
  return (
    <OpenedChip<CpuBlock>
      plan={CPU_PLAN}
      die={cpuDie(input)}
      label="The 2A03's die: each unit lit where the selected cycle was at work"
      details={(unit, only) => {
        const group = groups[unit];
        return group && <Registers group={group} only={only} />;
      }}
      levels={cycle && [cpuLevels(cycle)]}
      tips={tips}
    />
  );
}
