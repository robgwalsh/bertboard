/** What a chip's pin is, for its tooltip: its name, what it carries and what it is wired to. */

import type { PartInfo } from "../hardware-parts";
import { CHIPS, describePin, isSupplyPin, joinedTo, netOf, pinName, splitPin } from "./netlist";
import { CIRCUITS, type ChipRef } from "./nes-cpu-07";

/** `text` with its first letter a capital. */
function capital(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** What the pin `number` of the chip `ref` is, carries and joins. */
export function pinInfo(ref: ChipRef, number: number): PartInfo {
  const pin = `${ref}.${String(number)}`;
  const net = netOf(pin);
  const joined = joinedTo(pin).filter((other) => splitPin(other).ref !== ref);
  return {
    name: `${capital(CHIPS[ref].name)} pin ${String(number)}`,
    part: pinName(pin) ?? String(number),
    paragraphs: [net === undefined ? "Joined to nothing on this board." : net.about],
    facts: [
      ...(net === undefined || isSupplyPin(pin) || joined.length === 0
        ? []
        : [{ label: "Wired to", value: joined.map(describePin).join(", ") }]),
      ...(net?.circuit === undefined
        ? []
        : [{ label: "Circuit", value: CIRCUITS[net.circuit].name }]),
    ],
  };
}
