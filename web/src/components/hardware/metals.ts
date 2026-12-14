import { useEffect, useState } from "react";
import type { ChipPlan, PlannedChip } from "../../views/dies/chip-plan";
import { CPU_PLAN } from "../../views/dies/cpu-floorplan";
import { PPU_PLAN } from "../../views/dies/ppu-floorplan";
import type { TracedDie } from "../../views/dies/silicon";

/** The plans of the chips opened as packages, by the part of the board each opens from. */
const PLANS: Readonly<Partial<Record<string, ChipPlan>>> = { cpu: CPU_PLAN, ppu: PPU_PLAN };

/** The metal loaded so far: a chip opened again has its own at once. */
const loaded = new Map<PlannedChip, TracedDie>();

/** Loads the metal of each of a plan's chips. One that does not arrive is left out: the die is only plainer without. */
async function loadMetals(plan: ChipPlan): Promise<void> {
  await Promise.allSettled(
    plan.chips.map(async (chip) => {
      if (!loaded.has(chip)) {
        loaded.set(chip, await chip.metal());
      }
    }),
  );
}

/** Loads ahead what opening `part` of the board needs, if it needs anything. */
export async function prepare(part: string): Promise<void> {
  const plan = PLANS[part];
  if (plan !== undefined) {
    await loadMetals(plan);
  }
}

const metalsOf = (plan: ChipPlan) => plan.chips.map((chip) => loaded.get(chip));

/** The metal of each of a plan's chips, once it has loaded; the same list until one arrives. */
export function useMetals(plan: ChipPlan): readonly (TracedDie | undefined)[] {
  const [metals, setMetals] = useState(() => metalsOf(plan));
  const missing = metals.includes(undefined);
  useEffect(() => {
    if (!missing) {
      return;
    }
    let wanted = true;
    void loadMetals(plan).then(() => {
      if (wanted) {
        setMetals(metalsOf(plan));
      }
    });
    return () => {
      wanted = false;
    };
  }, [plan, missing]);
  return metals;
}
