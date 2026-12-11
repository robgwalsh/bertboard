import { useMemo, type CSSProperties } from "react";
import { entryForBoard } from "../../boards/catalogue";
import type { Cartridge, FrameSnapshot } from "../../emulator";
import {
  CHR_BANK_BYTES,
  PRG_BANK_BYTES,
  bankMap,
  heat,
  type Bank,
} from "../../views/bank-map-model";
import {
  cartridgeDie,
  mapperGroup,
  mapperWrites,
  screenSlots,
  type CartridgeBlock,
} from "../../views/dies/cartridge";
import { cartridgePlan } from "../../views/dies/cartridge-floorplan";
import { codePlace, dollar, row } from "../../views/dies/die";
import { TABLE_SIZE, drawPatternTable, paletteColours } from "../../views/dies/patterns";
import type { ChipViewProps } from "./chip-view";
import { DieWithRegisters } from "./DieWithRegisters";
import { PixelCanvas } from "./PixelCanvas";
import { usePanelPages } from "../panel-pages";
import { RegisterTable } from "./RegisterTable";

const NUMBER = new Intl.NumberFormat("en-US");

/** A way into the Board Library at the cartridge's board, where the library has it. */
function AboutBoard({ cartridge }: { readonly cartridge: Cartridge }) {
  const openBoard = usePanelPages()?.openBoard;
  const entry = entryForBoard(cartridge.board);
  if (openBoard === undefined || entry === undefined) {
    return null;
  }
  return (
    <p className="about-board">
      <button
        type="button"
        onClick={() => {
          openBoard(entry.id);
        }}
      >
        The {cartridge.board} board in the Board Library ›
      </button>{" "}
      drawn, with its memory map following the banks as the game switches them
    </p>
  );
}

function kib(bytes: number): string {
  return `${String(bytes / 1024)} KiB`;
}

function windowNames(bank: Bank): string {
  return bank.windows.map((start) => dollar(start, 4)).join(" ");
}

/**
 * The cartridge's memory, bank by bank: where the CPU's and the PPU's
 * windows onto it point at the end of the frame. Program banks glow with
 * the frame's reads of them.
 */
function BankStrips({
  cartridge,
  snapshot,
  which,
}: {
  readonly cartridge: Cartridge;
  readonly snapshot: FrameSnapshot;
  readonly which: "prg" | "chr";
}) {
  const map = bankMap(cartridge, snapshot.banks, snapshot.events);
  if (which === "prg") {
    return (
      <section className="bank-map">
        <h3 className="bank-map__title">
          PRG-ROM · {kib(cartridge.prgRomLength)} in {kib(PRG_BANK_BYTES)} banks
        </h3>
        <ol className="bank-map__banks" aria-label="Program ROM banks">
          {map.prg.map((bank) => {
            const shown = windowNames(bank);
            const style = { "--heat": heat(bank.reads, map.busiestPrg) } as CSSProperties;
            return (
              <li
                key={bank.index}
                className={shown === "" ? "bank-map__bank" : "bank-map__bank bank-map__bank--shown"}
                style={style}
                aria-label={`Bank ${String(bank.index)}: ${shown === "" ? "not shown" : `at ${shown}`}, ${NUMBER.format(bank.reads)} reads`}
              >
                <span className="bank-map__index">{bank.index}</span>
                <span className="bank-map__windows">{shown}</span>
              </li>
            );
          })}
        </ol>
      </section>
    );
  }
  return (
    <section className="bank-map">
      <h3 className="bank-map__title">
        {cartridge.chrIsRam ? "CHR-RAM" : cartridge.chrRamLength > 0 ? "CHR-ROM + RAM" : "CHR-ROM"}{" "}
        · {kib(cartridge.chrLength)} in {kib(CHR_BANK_BYTES)} banks
      </h3>
      <ol className="bank-map__banks bank-map__banks--chr" aria-label="Character memory banks">
        {map.chr.map((bank) => {
          const shown = windowNames(bank);
          return (
            <li
              key={bank.index}
              className={
                shown === ""
                  ? "bank-map__bank"
                  : "bank-map__bank bank-map__bank--shown bank-map__bank--chr"
              }
              aria-label={`Bank ${String(bank.index)}: ${shown === "" ? "not shown" : `at ${shown}`}`}
            >
              <span className="bank-map__index">{bank.index}</span>
              <span className="bank-map__windows">{shown}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** The four nametable slots, labelled with the screen of RAM each shows. */
function MirroringDiagram({ slots }: { readonly slots: readonly string[] }) {
  return (
    <div
      className="mirroring"
      role="img"
      aria-label={`Nametables show screens ${slots.join(", ")}`}
    >
      {slots.map((slot, index) => (
        <span
          key={dollar(0x2000 + index * 0x400, 4)}
          className={`mirroring__slot mirroring__slot--${slot}`}
        >
          <small>{dollar(0x2000 + index * 0x400, 4)}</small>
          {slot}
        </span>
      ))}
    </div>
  );
}

/** The cartridge: program ROM, the mapper and the tiles, with the bank map. */
export function CartridgeView({
  snapshot,
  traffic,
  cartridge,
  chips,
  cycle,
  inspector,
  partProps,
  hovered,
  initial,
}: ChipViewProps & { readonly initial: CartridgeBlock }) {
  const { mapper, vectors, patterns, ppu } = chips;
  const name = (addr: number) => {
    const label = inspector.placeName(codePlace(addr, snapshot.banks));
    return label === undefined ? dollar(addr, 4) : `${dollar(addr, 4)} (${label})`;
  };
  const writes = mapperWrites(cartridge, snapshot);
  const colours = paletteColours(ppu.palette, 0, inspector.palette);
  const hasMapper = cartridge.bankingChip !== undefined;
  const plan = useMemo(() => cartridgePlan(cartridge), [cartridge]);
  return (
    <DieWithRegisters<CartridgeBlock>
      die={cartridgeDie({ cartridge, mapper, snapshot, traffic, cycle })}
      label="The cartridge's board: each chip lit where the selected cycle used it"
      initial={!hasMapper && initial === "mapper" ? "prg" : initial}
      groups={{}}
      more={(focused) => {
        switch (focused) {
          case "prg":
            return (
              <>
                {!hasMapper && <AboutBoard cartridge={cartridge} />}
                <BankStrips cartridge={cartridge} snapshot={snapshot} which="prg" />
                <RegisterTable
                  group={{
                    title: "Vectors",
                    summary:
                      "The last six bytes of program space hold the addresses the CPU jumps to at power-on and on each interrupt, as the banks are mapped now.",
                    rows: [
                      row("$FFFA", "NMI", name(vectors.nmi)),
                      row("$FFFC", "Reset", name(vectors.reset)),
                      row("$FFFE", "IRQ/BRK", name(vectors.irq)),
                    ],
                  }}
                />
              </>
            );
          case "chr":
            return (
              <>
                <BankStrips cartridge={cartridge} snapshot={snapshot} which="chr" />
                <section className="registers-table" aria-label="Pattern tables">
                  <h3 className="registers-table__title">Pattern tables, as mapped now</h3>
                  <p className="registers-table__summary">
                    256 tiles at $0000 and 256 at $1000, drawn in background palette 0.
                  </p>
                  <div className="pattern-tables">
                    {[0, 1].map((table) => (
                      <figure key={table} className="pattern-tables__table">
                        <PixelCanvas
                          width={TABLE_SIZE}
                          height={TABLE_SIZE}
                          pixels={drawPatternTable(patterns, table, colours)}
                          label={`Pattern table ${dollar(table * 0x1000, 4)}`}
                        />
                        <figcaption>{dollar(table * 0x1000, 4)}</figcaption>
                      </figure>
                    ))}
                  </div>
                </section>
              </>
            );
          case "mapper":
            return (
              <>
                <AboutBoard cartridge={cartridge} />
                <RegisterTable group={mapperGroup(cartridge, mapper)} />
                <MirroringDiagram slots={screenSlots(mapper.pages)} />
                <section className="registers-table" aria-label="Writes this frame">
                  <h3 className="registers-table__title">Writes to the mapper this frame</h3>
                  {writes.length === 0 ? (
                    <p className="registers-table__summary">None.</p>
                  ) : (
                    <ol className="mapper-writes">
                      {writes.map((write) => (
                        <li key={write.index}>
                          <code>
                            {dollar(write.addr, 4)} ← {dollar(write.data, 2)}
                          </code>{" "}
                          {write.meaning}
                        </li>
                      ))}
                    </ol>
                  )}
                </section>
              </>
            );
        }
      }}
      partProps={partProps}
      hovered={hovered}
      plan={plan}
    />
  );
}
