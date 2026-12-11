import type { SVGProps } from "react";
import type { Cartridge } from "../../emulator";
import type { PlacedChip } from "../../views/board-diagram";
import type { CartridgeLayout, CartridgePart } from "../../views/cartridge-board";
import type { Box } from "../../views/dies/die";
import { CARTRIDGE, CARTRIDGE_LABEL, SLOT_THROAT, type ChipShape } from "../../views/motherboard";
import { chipInfo } from "../library/BoardDiagramView";
import { ChipPackage } from "./ChipPackage";
import type { PartProps } from "./use-part-tooltip";

/** Pins along a package's long side: about one every ten units, as a DIP's are spaced. */
function pinCount(width: number): number {
  return Math.max(4, Math.round(width / 10));
}

/** How the mainboard draws a part of the cartridge: a package with its name and size. */
function shapeOf(placed: PlacedChip): ChipShape {
  const { chip, tone } = placed;
  const box = { x: placed.x, y: placed.y, width: placed.width, height: placed.height };
  const sized = chip.size === "" ? [] : [chip.size];
  switch (chip.kind) {
    case "prg-rom":
      return { ...box, pins: 14, tone, title: "Program ROM", details: sized };
    case "chr-rom":
      return { ...box, pins: 14, tone, title: "Tile ROM", details: sized };
    case "chr-ram":
      return { ...box, pins: 14, tone, title: "Tile RAM", details: sized };
    case "mapper":
      return { ...box, pins: 8, square: true, tone, title: "Mapper", details: [chip.label] };
    case "prg-ram":
      return { ...box, pins: pinCount(box.width), tone, title: "PRG RAM", details: sized };
    case "logic":
    case "cic":
    case "audio":
    case "battery":
      return { ...box, pins: pinCount(box.width), tone, title: chip.label, details: sized };
  }
}

/** The box round `boxes`. */
function around(boxes: readonly Box[]): Box {
  const left = Math.min(...boxes.map((box) => box.x));
  const top = Math.min(...boxes.map((box) => box.y));
  const right = Math.max(...boxes.map((box) => box.x + box.width));
  const bottom = Math.max(...boxes.map((box) => box.y + box.height));
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** A coin cell, standing in its slot. */
function Battery({ placed }: { readonly placed: PlacedChip }) {
  const radius = Math.min(placed.width, placed.height) / 2 - 1;
  const x = placed.x + placed.width / 2;
  const y = placed.y + placed.height / 2;
  return (
    <>
      <circle cx={x} cy={y} r={radius} className="cartridge__battery" />
      <text x={x} y={y + 3} textAnchor="middle" className="cartridge__battery-mark">
        +
      </text>
    </>
  );
}

interface CartridgeArtProps {
  readonly cartridge: Cartridge;
  readonly layout: CartridgeLayout;
  readonly partProps: PartProps;
}

/** The board's outline: square where it goes into the connector, its other corners rounded. */
const OUTLINE = (() => {
  const { x, y, width, height } = CARTRIDGE;
  const r = 10;
  const n = String;
  return [
    `M${n(x)} ${n(y)}H${n(x + width)}V${n(y + height - r)}`,
    `A${n(r)} ${n(r)} 0 0 1 ${n(x + width - r)} ${n(y + height)}H${n(x + r)}`,
    `A${n(r)} ${n(r)} 0 0 1 ${n(x)} ${n(y + height - r)}Z`,
  ].join("");
})();

/**
 * The cartridge's board, plugged in: coming out of the connector's throat
 * over its foot, with the board's copper, the parts that only
 * explain themselves (RAM, battery, sound, lockout), and its name. The
 * parts that open views are drawn over the board's wires, by
 * {@link CartridgeChips}.
 */
export function CartridgeArt({ cartridge, layout, partProps }: CartridgeArtProps) {
  return (
    <g>
      <rect {...SLOT_THROAT} rx="1.5" className="mobo__mouth" />
      <path d={OUTLINE} className="mobo__cartridge" />
      <rect
        x={CARTRIDGE.x}
        y={CARTRIDGE.y}
        width={CARTRIDGE.width}
        height={4}
        className="cartridge__shade"
      />
      {layout.traces.map((trace) => (
        <path
          key={trace.d}
          d={trace.d}
          className={`cartridge__trace cartridge__trace--${trace.kind} tone--${trace.tone}`}
        />
      ))}
      {layout.others.map((placed) => {
        const { chip } = placed;
        const key = `cartridge:${chip.kind}:${chip.label}`;
        return (
          <g
            key={key}
            {...partProps(key, chipInfo(chip))}
            className={`cartridge__part tone--${placed.tone}`}
            role="img"
            aria-label={`${chip.label}${chip.size === "" ? "" : `, ${chip.size}`}`}
          >
            {chip.kind === "battery" ? (
              <Battery placed={placed} />
            ) : (
              <ChipPackage shape={shapeOf(placed)} />
            )}
          </g>
        );
      })}
      <text {...CARTRIDGE_LABEL} className="mobo__silk mobo__silk--big">
        {`CARTRIDGE · ${cartridge.board} · MAPPER ${String(cartridge.mapper)}`}
      </text>
    </g>
  );
}

/** What makes a part of the cartridge open its view: given the part, its accessible name and its box. */
export type OpenProps = (part: CartridgePart, box: Box) => SVGProps<SVGGElement>;

const OPENED: readonly CartridgePart[] = ["prg", "mapper", "chr"];

/**
 * The cartridge's parts that open a view: program ROM, character memory,
 * and the banking chips, which open the mapper's view together, as between
 * them they are the board's mapper. NROM has none.
 */
export function CartridgeChips({
  layout,
  openProps,
}: {
  readonly layout: CartridgeLayout;
  readonly openProps: OpenProps;
}) {
  return OPENED.map((part) => {
    const placed = layout.opens[part];
    if (placed.length === 0) {
      return null;
    }
    return (
      <g key={part} {...openProps(part, around(placed))}>
        {placed.map((chip) => (
          <ChipPackage key={`${chip.chip.label}:${String(chip.x)}`} shape={shapeOf(chip)} />
        ))}
      </g>
    );
  });
}
