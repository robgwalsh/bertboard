import { memo } from "react";
import type { PartInfo } from "../../views/hardware-parts";
import { pinKeyOf } from "../../views/netlist/lights";
import { CHIPS, CHIP_REFS, spotOf } from "../../views/netlist/netlist";
import { CHIP_PINS, type ChipRef } from "../../views/netlist/nes-cpu-07";
import { pinInfo } from "../../views/netlist/pin-info";

/** How tall a pin's place to point at is: the pin, its pad, and a little of the package. */
const REACH = 11;

interface PinPlace {
  readonly pin: string;
  readonly ref: ChipRef;
  readonly number: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
}

/** Every pin of the mainboard's chips, each as wide to point at as the pins are apart. */
const PIN_PLACES: ReadonlyMap<string, PinPlace> = new Map(
  CHIP_REFS.flatMap((ref) => {
    const { shape } = CHIPS[ref];
    const width = shape.width / shape.pins;
    return CHIP_PINS[ref].flatMap((_, index) => {
      const number = index + 1;
      const pin = `${ref}.${String(number)}`;
      const spot = spotOf(pin);
      return spot === undefined
        ? []
        : [[pin, { pin, ref, number, width, x: spot.x - width / 2, y: spot.y - REACH / 2 }]];
    });
  }),
);

/**
 * The places over the chips' pins that say what each is. There are about two
 * hundred and the board draws again with every frame, so they are drawn once
 * and share one pair of handlers, which must stay the same from draw to draw.
 */
export const PinLayer = memo(function PinLayer({
  explain,
  hide,
}: {
  readonly explain: (key: string, info: PartInfo, element: Element) => void;
  readonly hide: () => void;
}) {
  return (
    <g
      onPointerOver={(event) => {
        const element = event.target;
        const place = element instanceof SVGElement && PIN_PLACES.get(element.dataset["pin"] ?? "");
        if (place) {
          explain(pinKeyOf(place.pin), pinInfo(place.ref, place.number), element);
        }
      }}
      onPointerOut={hide}
    >
      {[...PIN_PLACES.values()].map(({ pin, ref, number, x, y, width }) => (
        <rect
          key={pin}
          data-pin={pin}
          x={x}
          y={y}
          width={width}
          height={REACH}
          role="img"
          aria-label={`${CHIPS[ref].name} pin ${String(number)}`}
          className={`board-pin tone--${CHIPS[ref].tone}`}
        />
      ))}
    </g>
  );
});
