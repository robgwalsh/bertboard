import { useMemo } from "react";
import type { Exhibit } from "../explorer";
import { controllerFrame } from "../views/controller-model";
import { Credits, Scoreboard } from "./Credits";
import type { Tour } from "./hardware/BoardLights";
import { HardwarePanel, type HardwareInspector, type PadsState } from "./hardware/HardwarePanel";
import { useSession } from "./session-context";

interface ExplorerProps {
  /** The console shown: switched on, never run. */
  readonly exhibit: Exhibit;
  /** Offers the games to open, from the empty cartridge slot. */
  readonly onFillSlot: () => void;
  /** The signal tour, as the Hardware panel takes it. */
  readonly tour: Tour | undefined;
  readonly onTour: (tour: Tour | undefined) => void;
}

/**
 * The home page: the Hardware panel across the whole page, showing a
 * console just switched on, for learning what each part of it is and does,
 * and the way to everything else: its empty cartridge slot opens the Play
 * dialog. No data flows, so there is nothing to pause or select; every part
 * can still be opened. The credits links float over its bottom left corner.
 */
export function Explorer({ exhibit, onFillSlot, tour, onTour }: ExplorerProps) {
  const session = useSession();
  const { snapshot } = exhibit;
  // The console never runs, so its chips are always as the snapshot holds them.
  const inspector = useMemo(
    (): HardwareInspector => ({
      chipsAt: () => ({ kind: "read", chips: snapshot.chips }),
      placeName: (place) => session.placeName(place),
      vramWriter: (addr) => session.vramWriter(addr),
      palette: session.palette,
      opcodes: session.opcodes,
    }),
    [session, snapshot],
  );
  const pads = useMemo(
    (): PadsState => ({ frame: controllerFrame(snapshot.events), held: snapshot.buttons }),
    [snapshot],
  );

  return (
    <main className="explorer">
      <HardwarePanel
        traffic={exhibit.traffic}
        cartridge={exhibit.cartridge}
        snapshot={snapshot}
        inspector={inspector}
        route={undefined}
        pads={pads}
        selected={undefined}
        idle
        onFillSlot={onFillSlot}
        tour={tour}
        onTour={onTour}
        corner={
          <p className="credits-links">
            <Credits /> · <Scoreboard />
          </p>
        }
      />
    </main>
  );
}
