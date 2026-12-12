import { describe, expect, it } from "vitest";
import type { Box } from "./dies/die";
import { canDraw } from "./stroke-font";
import { MAIN_TRACED } from "./traced/nes-cpu-07";
import {
  BOARD_NUMBER,
  CARTRIDGE,
  CELLS_BOTTOM,
  CELLS_X,
  CELL_STRIDE,
  CELL_WIDTH,
  CHIP_SHAPES,
  CRYSTAL,
  DIODE_ARRAYS,
  EXPANSION,
  FRONT_PANEL,
  JACKS,
  JACK_RADIUS,
  LABELS,
  LOGIC_CHIPS,
  MAINBOARD_CHIPS,
  COPPER,
  PASSIVES,
  TRACED_PASSIVES,
  isOverChip,
  POURS,
  PCB,
  PLAYER_Y,
  PLUGS,
  PORT_X,
  RF,
  SLOT,
  STICKER,
  SOLDER_PADS,
  SOLDER_PAD_RADIUS,
  WIRE_SHAPES,
  ZONE_WIDTH,
  notchPath,
  barrelOf,
  CHARACTER_ADVANCE,
  letteringOf,
  footprintOf,
  overlaps,
  pinsPath,
  segmentBox,
  segments,
  wireLabelBox,
  type Segment,
} from "./motherboard";
import { passiveBox, resistorBands, type Passive } from "./traced-board";
import { CELLS_PER_LINE } from "./pads-view";
import { WIRES } from "./xray-model";

function inside(inner: Box, outer: Box): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  );
}

/** Whether `segment`, drawn 3 units wide, crosses `box`. */
function crosses(segment: Segment, box: Box): boolean {
  return overlaps(segmentBox(segment, 3), box);
}

const MAINBOARD = MAINBOARD_CHIPS.map((chip) => ({
  name: chip,
  box: footprintOf(CHIP_SHAPES[chip]),
}));

/** Everything the drawing mounts on the mainboard besides its chips, by name. */
const MOUNTED: readonly { readonly name: string; readonly box: Box }[] = [
  ...LOGIC_CHIPS.map((chip) => ({ name: chip.label, box: footprintOf(chip) })),
  { name: "crystal", box: CRYSTAL },
  { name: "expansion port", box: EXPANSION },
  { name: "front panel", box: FRONT_PANEL },
  { name: "sticker", box: STICKER },
  ...PLUGS.map((plug, index) => ({ name: `plug ${String(index + 1)}`, box: plug })),
  ...DIODE_ARRAYS.map((array, index) => ({ name: `diodes ${String(index + 1)}`, box: array })),
  { name: "board number", box: BOARD_NUMBER },
];

/** Those and the small parts, which the wires lie over as they do over the copper. */
const FURNITURE: readonly { readonly name: string; readonly box: Box }[] = [
  ...MOUNTED,
  ...PASSIVES.map((passive) => ({ name: nameOf(passive), box: passiveBox(passive) })),
];

/** A passive's designator, or what and where it is when the photograph hides its designator. */
function nameOf(passive: Passive): string {
  return passive.ref ?? `${passive.kind} at ${String(passive.x)},${String(passive.y)}`;
}

/** The parts each wire is meant to run into or through. */
const ENDS: Readonly<Partial<Record<string, readonly string[]>>> = {
  pads: ["74HC368", "plug 1", "plug 2"],
};

describe("the mainboard drawing", () => {
  it("keeps its parts apart, but for the small parts that stand over a chip", () => {
    const parts = [...MAINBOARD, ...FURNITURE];
    const leaning = new Set(PASSIVES.filter(isOverChip).map(nameOf));
    const chips = new Set([...MAINBOARD_CHIPS, ...LOGIC_CHIPS.map((chip) => chip.label)]);
    const clashes = parts.flatMap((a, index) =>
      parts
        .slice(index + 1)
        .filter((b) => overlaps(a.box, b.box))
        .filter((b) => !(chips.has(a.name) && leaning.has(b.name)))
        .map((b) => `${a.name} / ${b.name}`),
    );
    expect(clashes).toEqual([]);
    expect(leaning.size).toBeLessThan(8);
  });

  it("keeps the board's own parts on the board, and the cartridge's on the cartridge", () => {
    for (const { name, box } of [...MAINBOARD, ...FURNITURE]) {
      expect(inside(box, PCB) || name.startsWith("plug") || name === "front panel", name).toBe(
        true,
      );
    }
    for (const chip of ["prg", "chr", "mapper"] as const) {
      expect(inside(footprintOf(CHIP_SHAPES[chip]), CARTRIDGE), chip).toBe(true);
    }
    expect(inside(SLOT, { ...PCB, height: PCB.height + SLOT.height })).toBe(true);
    for (const jack of Object.values(JACKS)) {
      const box = {
        x: jack.x - JACK_RADIUS,
        y: jack.y - JACK_RADIUS,
        width: 2 * JACK_RADIUS,
        height: 2 * JACK_RADIUS,
      };
      // The jacks stand out of the modulator's box on their barrels, as the photograph has them.
      expect(overlaps(barrelOf(jack), RF)).toBe(true);
      expect(overlaps(barrelOf(jack), box)).toBe(true);
    }
  });

  it("runs no wire over a part that is not its own, small parts aside", () => {
    const hits = WIRES.flatMap((wire) => {
      const allowed = ENDS[wire] ?? [];
      return segments(WIRE_SHAPES[wire].d).flatMap((segment) =>
        MOUNTED.filter(
          ({ name, box }) => !allowed.some((end) => name.startsWith(end)) && crosses(segment, box),
        ).map(({ name }) => `${wire} / ${name}`),
      );
    });
    expect(hits).toEqual([]);
  });

  it("writes each wire's count clear of the board's parts", () => {
    const parts = [...MAINBOARD, ...FURNITURE];
    const clashes = WIRES.flatMap((wire) =>
      parts
        .filter(({ box }) => overlaps(wireLabelBox(wire), box))
        .map(({ name }) => `${wire} / ${name}`),
    );
    expect(clashes).toEqual([]);
  });

  it("puts every solder pad on the board, off the parts and their printing", () => {
    const keepOff = [...MAINBOARD, ...FURNITURE];
    const clashes = SOLDER_PADS.flatMap(([x, y]) => {
      const via = {
        x: x - SOLDER_PAD_RADIUS,
        y: y - SOLDER_PAD_RADIUS,
        width: 2 * SOLDER_PAD_RADIUS,
        height: 2 * SOLDER_PAD_RADIUS,
      };
      const where = `pad at ${String(x)},${String(y)}`;
      return [
        ...(inside(via, PCB) ? [] : [`${where} / off the board`]),
        ...keepOff.filter(({ box }) => overlaps(via, box)).map(({ name }) => `${where} / ${name}`),
      ];
    });
    expect(clashes).toEqual([]);
    expect(SOLDER_PADS.length).toBeGreaterThan(100);
  });

  it("draws each traced shape once, and none empty", () => {
    const pointKey = ([x, y]: readonly [number, number]) => `${String(x)},${String(y)}`;
    for (const [name, keys] of [
      ["pours", POURS],
      ["copper", COPPER.map((track) => track.d)],
      ["pads", SOLDER_PADS.map(pointKey)],
      ["passives", PASSIVES.map((passive) => pointKey([passive.x, passive.y]))],
    ] as const) {
      expect(new Set(keys).size, name).toBe(keys.length);
      expect(keys.includes(""), name).toBe(false);
    }
  });

  it("prints every label in our font, and none of the maker's marks", () => {
    expect(MAIN_TRACED.labels.length).toBeGreaterThan(100);
    for (const label of MAIN_TRACED.labels) {
      for (const character of label.text) {
        expect(canDraw(character), `${label.text}: ${character}`).toBe(true);
      }
      expect(label.text).not.toMatch(/nintendo|©/i);
    }
    expect(LABELS.every((label) => label.d !== "" && label.width > 0)).toBe(true);
  });

  it("letters every chip inside its package", () => {
    for (const [chip, shape] of Object.entries(CHIP_SHAPES)) {
      const { title, details } = letteringOf(shape);
      const lines = [
        { text: shape.title, ...title },
        ...shape.details.map((text, index) => ({ text, ...details[index] })),
      ];
      for (const { text, size, y } of lines) {
        expect(size, `${chip}: ${text}`).toBeDefined();
        expect(size, `${chip}: ${text}`).toBeGreaterThan(0);
        expect(
          text.length * CHARACTER_ADVANCE * (size ?? 0),
          `${chip}: ${text}`,
        ).toBeLessThanOrEqual(shape.width);
        expect(y, `${chip}: ${text}`).toBeLessThanOrEqual(shape.height);
      }
    }
  });

  it("gives no two passives the same designator", () => {
    const refs = PASSIVES.flatMap((passive) => (passive.ref === undefined ? [] : [passive.ref]));
    expect(new Set(refs).size).toBe(refs.length);
  });

  it("leaves a moved part's solder joints where the photograph has them", () => {
    const moved = PASSIVES.filter(
      (passive, index) =>
        passive.x !== TRACED_PASSIVES[index]?.passive.x ||
        passive.y !== TRACED_PASSIVES[index].passive.y,
    );
    expect(moved.some((passive) => passive.joints.length > 0)).toBe(true);
    PASSIVES.forEach((passive, index) => {
      const traced = TRACED_PASSIVES[index]?.passive;
      expect(
        passive.joints.map(([x, y]) => [passive.x + x, passive.y + y]),
        nameOf(passive),
      ).toEqual(traced?.joints.map(([x, y]) => [traced.x + x, traced.y + y]));
    });
  });

  it("ends each wire that reaches the cartridge at the connector while the slot is empty", () => {
    for (const wire of WIRES) {
      const { d, empty } = WIRE_SHAPES[wire];
      if (empty === undefined) {
        continue;
      }
      const runs = segments(empty);
      expect(runs.at(-1)?.y2, wire).toBe(SLOT.y + SLOT.height);
      expect(segments(d).length).toBe(runs.length);
    }
  });

  it("fits a whole line of reads beside each pad, above the player's name", () => {
    const right = CELLS_X + (CELLS_PER_LINE - 1) * CELL_STRIDE + CELL_WIDTH;
    expect(right).toBeLessThanOrEqual(ZONE_WIDTH / 2);
    expect(PORT_X[1] - PORT_X[0]).toBe(ZONE_WIDTH / 2);
    expect(CELLS_BOTTOM).toBeLessThan(PLAYER_Y - 11);
  });
});

describe("resistorBands", () => {
  it("reads a value as two digits and a power of ten, as the colour code does", () => {
    expect(resistorBands(10_000)).toEqual([1, 0, 3]);
    expect(resistorBands(5_600)).toEqual([5, 6, 2]);
    expect(resistorBands(4_700)).toEqual([4, 7, 2]);
    expect(resistorBands(220)).toEqual([2, 2, 1]);
  });
});

describe("pinsPath", () => {
  const pins = (d: string) => d.split("z").length - 1;

  it("gives a long package two rows of pins", () => {
    expect(pins(pinsPath({ x: 0, y: 0, width: 100, height: 30, pins: 8 }))).toBe(16);
  });

  it("gives a square package pins on all four sides", () => {
    expect(pins(pinsPath({ x: 0, y: 0, width: 100, height: 100, pins: 10, square: true }))).toBe(
      40,
    );
  });
});

describe("notchPath", () => {
  it("cuts the notch into the middle of the package's left end", () => {
    expect(notchPath({ x: 10, y: 20, width: 100, height: 30 })).toBe("M10 30a5 5 0 0 1 0 10z");
  });
});
