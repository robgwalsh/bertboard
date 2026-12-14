/**
 * What an opened chip's drawing shows besides its units' values: its
 * package cut open, its die and the metal on it, and every part of the die
 * that has a name, each where its die has it and each explained.
 */

import type { PartInfo } from "../hardware-parts";
import type { ChipRef } from "../netlist/nes-cpu-07";
import type { Box, Tone } from "./die";
import { PACKAGE, openPackage, type OpenPackage } from "./package";
import { placeDie, type PlacedDie, type TracedDie, type Turn } from "./silicon";

/** A part as it is written down: its places are in its die's picture. */
export interface PartNote<Unit extends string = string> {
  readonly id: string;
  /** What it is called on the drawing. */
  readonly label: string;
  /** The unit it is part of, if it is part of one. */
  readonly unit?: Unit;
  readonly boxes: readonly Box[];
  readonly info: Omit<PartInfo, "facts">;
  /** The parts its output goes to, by id: only where the sources say so. */
  readonly feeds?: readonly string[];
  /** What of its unit's details it explains with: the registers it holds, by name, or a picture. */
  readonly shows?: readonly string[];
}

/** A part in its place on the drawing. */
export interface DiePart<Unit extends string = string> {
  readonly id: string;
  readonly label: string;
  readonly unit: Unit | undefined;
  readonly tone: Tone;
  readonly boxes: readonly Box[];
  readonly info: PartInfo;
  /** What of its unit's details it explains with: the registers it holds, by name, or a picture. */
  readonly shows: readonly string[];
  /** The parts it feeds and is fed by, by id. */
  readonly joined: readonly string[];
}

/** One chip of a drawing: its package, its die, and its metal. */
export interface PlannedChip {
  /** Its designator on the mainboard, whose netlist says what its pins join; none for a controller's chip. */
  readonly ref: ChipRef | undefined;
  /** Its pins' names, pin 1 first. */
  readonly pinNames: readonly string[];
  readonly marking: string;
  readonly tone: Tone;
  readonly package: OpenPackage;
  readonly placed: PlacedDie;
  /** The die's metal, traced or drawn. */
  readonly metal: () => Promise<TracedDie>;
  /** What the bare die is, for its tooltip. */
  readonly about: PartInfo;
  /** What each pin joins inside the chip, by pin: parts of the die, by id. */
  readonly serves: Readonly<Partial<Record<number, readonly string[]>>>;
}

/** Everything an opened chip's drawing shows but its units' values. */
export interface ChipPlan {
  readonly width: number;
  readonly height: number;
  readonly chips: readonly PlannedChip[];
  readonly parts: readonly DiePart[];
  /** What shows when the chip is opened: its die, in the middle of its package. */
  readonly home: Box;
}

/** How tall an opened package's body is drawn, and its die in it. */
const BODY_HEIGHT = 1320;
const DIE_HEIGHT = 1000;

/** What a chip is drawn from. */
export interface ChipNote extends Omit<PlannedChip, "package" | "placed"> {
  /** Its package's proportions: the mainboard's drawing of it. */
  readonly shape: { readonly width: number; readonly height: number };
  /** The die's picture's size, and how it is turned to lie in the package. */
  readonly picture: { readonly width: number; readonly height: number };
  readonly turn: Turn;
  /** The bond pads' middles in the picture, by pin, and how wide they are. */
  readonly pads: readonly (readonly [x: number, y: number])[];
  readonly padSize: number;
}

/** A chip in its opened package, the package's top left at `x`, `y`. */
export function planChip(note: ChipNote, x: number, y: number): PlannedChip {
  const { shape, picture, turn, pads, padSize, ...rest } = note;
  const body: Box = {
    x,
    y,
    width: Math.round((BODY_HEIGHT * shape.width) / shape.height),
    height: BODY_HEIGHT,
  };
  const onItsSide = turn === 90 || turn === 270;
  const scale = DIE_HEIGHT / (onItsSide ? picture.width : picture.height);
  const width = (onItsSide ? picture.height : picture.width) * scale;
  const placed = placeDie(
    picture,
    turn,
    { x: body.x + (body.width - width) / 2, y: body.y + (body.height - DIE_HEIGHT) / 2 },
    scale,
  );
  const boxes = pads.map(([padX, padY]) =>
    placed.boxOf({ x: padX - padSize / 2, y: padY - padSize / 2, width: padSize, height: padSize }),
  );
  return { ...rest, placed, package: openPackage(body, placed.box, boxes) };
}

/** A chip that has its drawing to itself, its pins' names just inside the drawing's edges. */
export function soleChip(note: ChipNote): PlannedChip {
  return planChip(note, PACKAGE.margin / 2, PACKAGE.margin);
}

/** The pins `from` to `to`, all joined to `parts`, for `serves`. */
export function pinsFrom(
  from: number,
  to: number,
  parts: readonly string[],
): Readonly<Record<number, readonly string[]>> {
  return Object.fromEntries(
    Array.from({ length: to - from + 1 }, (_, index) => [from + index, parts] as const),
  );
}

/** The room a chip's package takes, with its pins and their names. */
export function chipFrame(chip: PlannedChip): Box {
  const { body } = chip.package;
  const { margin } = PACKAGE;
  return {
    x: body.x - margin / 2,
    y: body.y - margin,
    width: body.width + margin,
    height: body.height + 2 * margin,
  };
}

/** The middle of a chip's package, from its top row of pins to its bottom one, round its die. */
export function chipHome(chip: PlannedChip): Box {
  const { die } = chip.package;
  const frame = chipFrame(chip);
  const width = die.width * 1.2;
  return { x: die.x + (die.width - width) / 2, y: frame.y, width, height: frame.height };
}

/**
 * `notes` in their places on `placed`, each saying what it feeds and what
 * feeds it, in the colour of its unit.
 */
export function placeParts<Unit extends string>(
  notes: readonly PartNote<Unit>[],
  placed: PlacedDie,
  toneOf: (unit: Unit | undefined) => Tone,
): DiePart<Unit>[] {
  const names = new Map(notes.map((note) => [note.id, note.info.name]));
  const named = (ids: readonly string[]) => ids.map((id) => names.get(id) ?? id).join(", ");
  return notes.map((note) => {
    const feeds = note.feeds ?? [];
    const fedBy = notes.filter((other) => other.feeds?.includes(note.id)).map(({ id }) => id);
    return {
      id: note.id,
      label: note.label,
      unit: note.unit,
      tone: toneOf(note.unit),
      boxes: note.boxes.map(placed.boxOf),
      shows: note.shows ?? [],
      joined: [...new Set([...feeds, ...fedBy])],
      info: {
        ...note.info,
        facts: [
          ...(fedBy.length === 0 ? [] : [{ label: "Fed by", value: named(fedBy) }]),
          ...(feeds.length === 0 ? [] : [{ label: "Feeds", value: named(feeds) }]),
        ],
      },
    };
  });
}

/** The drawing of `chip` by itself, opened on its die. */
export function planSoleChip(chip: PlannedChip, parts: readonly DiePart[]): ChipPlan {
  const frame = chipFrame(chip);
  return {
    width: frame.x + frame.width,
    height: frame.y + frame.height,
    chips: [chip],
    parts,
    home: chipHome(chip),
  };
}
