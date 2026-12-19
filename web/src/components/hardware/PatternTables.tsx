import type { ChipState } from "../../chip-state";
import type { Rgb } from "../../emulator";
import { dollar } from "../../views/dies/die";
import { TABLE_SIZE, drawPatternTable, paletteColours } from "../../views/dies/patterns";
import { PixelCanvas } from "./PixelCanvas";

interface PatternTablesProps {
  readonly chips: ChipState;
  /** The colour of each of the 64 colour indices. */
  readonly palette: readonly Rgb[];
}

/**
 * The tiles the PPU sees: both pattern tables through the banks most of the
 * picture was drawn with, in the first background palette.
 */
export function PatternTables({ chips, palette }: PatternTablesProps) {
  const colours = paletteColours(chips.ppu.palette, 0, palette);
  return (
    <section className="registers-table" aria-label="Pattern tables">
      <h3 className="registers-table__title">Pattern tables, as the picture was drawn</h3>
      <div className="pattern-tables">
        {[0, 1].map((table) => (
          <figure key={table} className="pattern-tables__table">
            <PixelCanvas
              width={TABLE_SIZE}
              height={TABLE_SIZE}
              pixels={drawPatternTable(chips.picturePatterns, table, colours)}
              label={`Pattern table ${dollar(table * 0x1000, 4)}`}
            />
            <figcaption>{dollar(table * 0x1000, 4)}</figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
}
