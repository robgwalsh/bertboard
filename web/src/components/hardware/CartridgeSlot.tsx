import { useId, type CSSProperties } from "react";
import {
  COLUMNS,
  PIN_GROUPS,
  ROW,
  pinLevel,
  pinsOf,
  toneOfPin,
  type PinGroup,
  type PinSignal,
} from "../../views/cartridge-connector";
import { CHARACTER_ADVANCE, SLOT, SLOT_PINOUT } from "../../views/motherboard";
import { supportInfo } from "../../views/hardware-parts";
import type { Wire, WireLoad } from "../../views/xray-model";
import { ConnectorBody } from "./ConnectorBody";
import { activation, type PartProps } from "./use-part-tooltip";

const { mouth: MOUTH, bands: BANDS, band: BAND_HEIGHT, name: NAME_SIZE } = SLOT_PINOUT;
const PITCH = MOUTH.width / ROW;

/** Whether a group's name fits under its pins. */
function nameFits(group: PinGroup): boolean {
  const width = (group.last - group.first + 1) * PITCH;
  return group.name.length * NAME_SIZE * CHARACTER_ADVANCE <= width - 2;
}

interface CartridgeSlotProps {
  /** Whether no cartridge is in it. */
  readonly empty: boolean;
  /** Offers the games to open, from the empty slot; undefined where nothing can. */
  readonly onFill: (() => void) | undefined;
  readonly partProps: PartProps;
  /** How busy each wire was this frame, which the pins carrying the same bytes show. */
  readonly loads: Readonly<Record<Wire, WireLoad>>;
  /** The signals the selected cycle used, while paused. */
  readonly signals: readonly PinSignal[];
}

/**
 * The 72-pin cartridge connector as a bus: each of its 36 contacts (a pin of
 * the top row, and the one behind it) in the colour of what it carries,
 * under bands naming the pins of both rows. Pins glow with the frame's
 * traffic and light with the selected cycle's. Empty, it is the way in: it
 * glows softly, pulsing, and offers a game to play.
 */
export function CartridgeSlot({ empty, onFill, partProps, loads, signals }: CartridgeSlotProps) {
  const lit = new Set(signals);
  const level = (signal: PinSignal) => (empty ? 0 : pinLevel(signal, loads));
  const open = empty && onFill !== undefined;
  const glowId = useId();
  const middle = SLOT.x + SLOT.width / 2;
  const role = open
    ? {
        role: "button",
        tabIndex: 0,
        "aria-label": "Empty cartridge slot: play a game",
        ...activation(onFill),
      }
    : {
        role: "img",
        "aria-label": empty ? "The cartridge connector, empty" : "The cartridge connector",
      };
  return (
    <g
      {...partProps("slot", supportInfo("slot"))}
      {...role}
      className={["slot", empty && "slot--empty", open && "slot--open"]
        .filter((name) => name !== false)
        .join(" ")}
    >
      {open && (
        <>
          <filter id={glowId} x="-10%" y="-30%" width="120%" height="160%">
            <feGaussianBlur stdDeviation="7" />
          </filter>
          <rect {...SLOT} rx="3" filter={`url(#${glowId})`} className="slot__glow" />
        </>
      )}
      <ConnectorBody box={SLOT} />
      <rect {...MOUTH} rx={2} className="mobo__mouth" />
      {COLUMNS.map(({ front, back }, index) => {
        const glow = Math.max(level(front.signal), level(back.signal));
        const on = lit.has(front.signal) || lit.has(back.signal);
        return (
          <rect
            key={front.number}
            x={MOUTH.x + index * PITCH + PITCH / 2 - 2}
            y={MOUTH.y + 3}
            width={4}
            height={MOUTH.height - 6}
            className={on ? "slot__contact slot__contact--lit" : "slot__contact"}
            style={{ "--level": glow } as CSSProperties}
          />
        );
      })}
      {PIN_GROUPS.map((group) => {
        const pins = pinsOf(group);
        const signal = pins[0]?.signal ?? "power";
        const x = MOUTH.x + group.first * PITCH + 1;
        const width = (group.last - group.first + 1) * PITCH - 2;
        const y = BANDS[group.row];
        return (
          <g
            key={`${group.row}:${String(group.first)}`}
            className={[
              "slot__band",
              `tone--${toneOfPin(signal)}`,
              lit.has(signal) && "slot__band--lit",
            ]
              .filter((name) => name !== false)
              .join(" ")}
            style={{ "--level": level(signal) } as CSSProperties}
          >
            <rect x={x} y={y} width={width} height={BAND_HEIGHT} rx={1} />
            {nameFits(group) && (
              <text
                x={x + width / 2}
                y={y + BAND_HEIGHT + NAME_SIZE + 1}
                textAnchor="middle"
                className="slot__name"
                style={{ fontSize: NAME_SIZE }}
              >
                {group.name}
              </text>
            )}
          </g>
        );
      })}
      <text x={middle} y={SLOT.y + 12} className="mobo__print">
        72-PIN CARTRIDGE CONNECTOR
      </text>
      {empty && (
        <text x={middle} y={SLOT.y + SLOT.height - 16} textAnchor="middle" className="slot__invite">
          {open ? "PLAY A GAME ›" : "NO CARTRIDGE"}
        </text>
      )}
    </g>
  );
}
