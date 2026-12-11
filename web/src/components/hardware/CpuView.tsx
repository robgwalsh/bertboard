import { cpuDie, cpuGroups, type CpuBlock } from "../../views/dies/cpu";
import { CPU_PLAN, isApuUnit } from "../../views/dies/cpu-floorplan";
import type { ChipViewProps } from "./chip-view";
import { DieWithRegisters } from "./DieWithRegisters";

/**
 * Inside the 2A03, drawn as its die: the 6502's units, the DMA units and
 * the ports; the APU's units open the APU.
 */
export function CpuView({
  snapshot,
  chips,
  cycle,
  inspector,
  partProps,
  hovered,
  onZoom,
}: ChipViewProps) {
  const input = { snapshot, cycle, chips, opcodes: inspector.opcodes };
  return (
    <DieWithRegisters<CpuBlock>
      die={cpuDie(input)}
      label="The 2A03's die: each unit lit where the selected cycle was at work"
      initial="index"
      groups={cpuGroups(input, inspector.placeName)}
      onZoom={(block, start) => {
        if (isApuUnit(block.id)) {
          onZoom({ kind: "apu", focus: block.id }, start);
        }
      }}
      partProps={partProps}
      hovered={hovered}
      plan={CPU_PLAN}
    />
  );
}
