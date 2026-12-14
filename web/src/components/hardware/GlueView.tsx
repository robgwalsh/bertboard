import { dollar } from "../../views/dies/die";
import {
  DECODE_RANGES,
  FETCHES,
  busDot,
  decodeRow,
  glueDie,
  type GlueBlock,
} from "../../views/dies/glue";
import { GLUE_PLAN } from "../../views/dies/glue-floorplan";
import type { ChipViewProps } from "./chip-view";
import { OpenedDie } from "./OpenedDie";

/** The decoder's cases, the selected cycle's lit. */
function DecoderTable({ addr }: { readonly addr: number | undefined }) {
  const lit = addr === undefined ? -1 : decodeRow(addr);
  return (
    <section className="registers-table" aria-label="Address decoding">
      <table>
        <thead>
          <tr>
            <th scope="col">A15 A14 A13</th>
            <th scope="col">Addresses</th>
            <th scope="col">Select</th>
            <th scope="col">Who answers</th>
          </tr>
        </thead>
        <tbody>
          {DECODE_RANGES.map((range, index) => (
            <tr
              key={range.lines}
              className={index === lit ? "registers-table--lit" : undefined}
              aria-current={index === lit ? "true" : undefined}
            >
              <td className="registers-table__address">{range.lines.split("").join("   ")}</td>
              <td className="registers-table__range">
                {dollar(range.start, 4)}–{dollar(range.end, 4)}
              </td>
              <td>{range.signal ?? "—"}</td>
              <td>{range.answers}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/** The PPU's four fetches, the one under way at the selected dot lit. */
function FetchStrip({
  scanline,
  dot,
  rendering,
}: {
  readonly scanline: number;
  readonly dot: number;
  readonly rendering: boolean;
}) {
  const now = busDot(scanline, dot, rendering);
  return (
    <section aria-label="The PPU's fetches">
      <p className="drawer-note">
        Line {scanline}, dot {dot}: {now.text}
      </p>
      <ol className="fetch-strip">
        {FETCHES.map((fetch, index) => (
          <li
            key={fetch}
            className={index === now.fetch ? "fetch-strip--lit" : undefined}
            aria-current={index === now.fetch ? "step" : undefined}
          >
            <span className="fetch-strip__dots">
              {index === now.fetch ? (now.latching ? "ALE · address" : "data") : "2 dots"}
            </span>
            {fetch}
          </li>
        ))}
      </ol>
    </section>
  );
}

/** The mainboard's glue: the address decoder and the PPU's address latch. */
export function GlueView({ snapshot, cartridge, cycle, tips }: ChipViewProps) {
  return (
    <OpenedDie<GlueBlock>
      die={glueDie(snapshot, cycle, cartridge)}
      label="The glue logic's two dies: each lit where the selected cycle used it"
      details={(focused) =>
        focused === "decoder" ? (
          <DecoderTable addr={cycle?.addr} />
        ) : (
          <FetchStrip
            scanline={cycle?.scanline ?? 0}
            dot={cycle?.dot ?? 0}
            rendering={cycle?.rendering ?? false}
          />
        )
      }
      tips={tips}
      plan={GLUE_PLAN}
    />
  );
}
