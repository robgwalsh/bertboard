import type { MapWindow } from "../../boards/types";

/** What each look of a memory map's slice means, in the order the legend lists them. */
const LOOKS: Readonly<Record<MapWindow["kind"], string>> = {
  "fixed-rom": "ROM that never changes",
  "switchable-rom": "ROM, switchable",
  ram: "RAM, which the game can write to",
  "switchable-ram": "RAM, switchable",
  open: "Nothing connected",
};

/** How to read the memory maps beside the boards: what they are, and what their colours and stripes mean. */
export function MapLegend() {
  return (
    <section className="map-legend" aria-label="How to read the memory maps">
      <p className="map-legend__words">
        The bars beside each board are its memory maps: what the CPU, which runs the program, and
        the PPU, which draws the picture, find in the cartridge at each address. Where a bar is
        striped, the game chooses which piece (a bank) of a bigger memory shows there. Point at a
        slice to light the chips behind it, or at a chip to light its slices.
      </p>
      <ul className="map-legend__looks">
        {Object.entries(LOOKS).map(([kind, meaning]) => (
          <li key={kind} className="map-legend__look">
            <span
              className={`map-legend__swatch memory-map__window memory-map__window--${kind}`}
              aria-hidden="true"
            />
            {meaning}
          </li>
        ))}
      </ul>
    </section>
  );
}
