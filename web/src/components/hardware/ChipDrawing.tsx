import { memo, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { ChipPlan } from "../../views/dies/chip-plan";
import { piecesOf, type Box, type Die } from "../../views/dies/die";
import { PACKAGE, runPath } from "../../views/dies/package";
import { runInfo, type Levels } from "../../views/dies/runs";
import { outlineOf, type TracedDie } from "../../views/dies/silicon";
import { coverOf, nameClearOf, wordsFor, type Word, type Words } from "../../views/dies/words";
import type { PartInfo } from "../../views/hardware-parts";
import { unitKey } from "./LiveDetails";
import { useMetals } from "./metals";
import { PackageArt } from "./PackageArt";
import { CHIP_FURTHEST, type OpenedView } from "./use-opened-view";
import { usePanZoom } from "./use-pan-zoom";
import { activation, type PartTooltip } from "./use-part-tooltip";

/** The tooltip keys of the fine parts, which say what each is. */
export const PART = "die-part:";
const RUN = "die-run:";
const DIE = "die:";

/** How round the corners of the clearing behind words are, as a part of their size. */
const CLEARING = 0.3;

/** The CSS pixels to a unit at which a unit starts to show its parts, their names and the lines between them, and shows them in full. */
const CLOSE = { from: 1.1, full: 1.9 } as const;

const runKey = (chip: number, pin: number) => `${RUN}${String(chip)}:${String(pin)}`;

function WordLine({ word, className }: { readonly word: Word; readonly className: string }) {
  return (
    <text x={word.x} y={word.y} fontSize={word.size} className={className}>
      {word.text}
    </text>
  );
}

function WordsOn({ words, kind }: { readonly words: Words; readonly kind: "unit" | "part" }) {
  const { turned, title, lines, plate } = words;
  return (
    <g
      transform={
        turned === undefined ? undefined : `rotate(-90 ${String(turned.x)} ${String(turned.y)})`
      }
    >
      <rect {...plate} rx={title.size * CLEARING} className="chip-words__clearing" />
      <WordLine word={title} className={`chip-words__${kind}`} />
      {lines.map((line) => (
        <WordLine key={line.text} word={line} className="chip-words__line" />
      ))}
    </g>
  );
}

interface FinePartsProps {
  readonly plan: ChipPlan;
  readonly explain: PartTooltip["explain"];
  readonly hide: PartTooltip["hide"];
  /** Keeps the drawer open on the unit a part is in. */
  readonly onUnit: (unit: string, element: Element) => void;
}

/**
 * The places over an opened chip that say what they are: the die, each
 * named part of it, and each pin with its lead, bond wire and pad. There
 * are many, and the view draws again with every frame, so they are drawn
 * once and share their handlers, which must stay the same from draw to draw.
 */
const FineParts = memo(function FineParts({ plan, explain, hide, onUnit }: FinePartsProps) {
  const infos = useMemo(
    () =>
      new Map<string, PartInfo>([
        ...plan.parts.map((part) => [PART + part.id, part.info] as const),
        ...plan.chips.flatMap((chip, index) => [
          [DIE + String(index), chip.about] as const,
          ...chip.package.pins.map(
            ({ number }) => [runKey(index, number), runInfo(chip, number, plan.parts)] as const,
          ),
        ]),
      ]),
    [plan],
  );
  return (
    <g
      onPointerOver={(event) => {
        const element = event.target;
        const key = element instanceof SVGElement ? element.dataset["fine"] : undefined;
        const info = key === undefined ? undefined : infos.get(key);
        if (key !== undefined && info !== undefined && element instanceof SVGElement) {
          explain(key, info, element);
        }
      }}
      onPointerOut={hide}
      onClick={(event) => {
        const element = event.target;
        const unit = element instanceof SVGElement ? element.dataset["unit"] : undefined;
        if (unit !== undefined && element instanceof SVGElement) {
          onUnit(unit, element);
        }
      }}
    >
      {plan.parts.map((part) => (
        <path
          key={part.id}
          d={outlineOf(part.boxes)}
          data-fine={PART + part.id}
          data-unit={part.unit}
          role="img"
          aria-label={part.info.name}
          className={`die-part tone--${part.tone}`}
        />
      ))}
      {plan.chips.map((chip, index) =>
        chip.package.pins.map((run) => (
          <g key={runKey(index, run.number)} className={`die-run tone--${chip.tone}`}>
            <path
              d={runPath(run)}
              data-fine={runKey(index, run.number)}
              strokeWidth={PACKAGE.leadReach}
              className="die-run__reach"
            />
            <rect
              {...run.pin}
              data-fine={runKey(index, run.number)}
              role="img"
              aria-label={`Pin ${String(run.number)}, ${chip.pinNames[run.number - 1] ?? ""}`}
              className="die-run__end"
            />
            <rect {...run.pad} data-fine={runKey(index, run.number)} className="die-run__end" />
          </g>
        )),
      )}
    </g>
  );
});

/** The lines between the parts of each unit, once close enough to want them. */
const Dividers = memo(function Dividers({
  plan,
  px,
}: {
  readonly plan: ChipPlan;
  readonly px: number;
}) {
  const shown = Math.min(1, (px - CLOSE.from) / (CLOSE.full - CLOSE.from));
  return (
    shown > 0 && (
      <path
        d={plan.units.map((unit) => unit.dividers).join("")}
        opacity={shown}
        aria-hidden="true"
        className="die-dividers"
      />
    )
  );
});

/** The bare silicon, under everything on it, which explains what a die is. */
const DieGround = memo(function DieGround({ plan, explain, hide }: Omit<FinePartsProps, "onUnit">) {
  return plan.chips.map((chip, index) => (
    <rect
      key={String(chip.package.die.x)}
      {...chip.package.die}
      role="img"
      aria-label={chip.about.name}
      className={`die-ground tone--${chip.tone}`}
      onPointerEnter={(event) => {
        explain(DIE + String(index), chip.about, event.currentTarget);
      }}
      onPointerLeave={hide}
    />
  ));
});

interface FineWordsProps {
  readonly plan: ChipPlan;
  readonly px: number;
  /** Where the units' own words are. */
  readonly taken: readonly Box[];
}

/** Whether two sets of words cover the same places, near enough that nothing beside them need move. */
function sameCover(one: readonly Box[], other: readonly Box[], px: number): boolean {
  const near = (a: number, b: number) => Math.abs(a - b) * px < 12;
  return (
    one.length === other.length &&
    one.every((box, index) => {
      const against = other[index];
      return (
        against !== undefined &&
        near(box.x, against.x) &&
        near(box.y, against.y) &&
        near(box.width, against.width) &&
        near(box.height, against.height)
      );
    })
  );
}

/**
 * The names of the fine parts and of the pins, as many as have room clear of
 * the units' words, those of parts in a unit only close up; drawn again only
 * when the zoom or those words change.
 */
const FineWords = memo(
  function FineWords({ plan, px, taken }: FineWordsProps) {
    return (
      <g aria-hidden="true" className="chip-words">
        {plan.parts.map((part) => {
          const [box] = part.boxes;
          const named = part.unit === undefined || px >= CLOSE.from;
          const words = named && box && nameClearOf(box, part.label, taken, px);
          return (
            words && (
              <g key={part.id} className={`tone--${part.tone}`}>
                <WordsOn words={words} kind="part" />
              </g>
            )
          );
        })}
        {plan.chips.map((chip, index) =>
          chip.package.pins.map(({ number, pin, below }) => {
            const name = chip.pinNames[number - 1] ?? "";
            const pitch = (chip.package.body.width / chip.package.pins.length) * 2;
            const size = Math.min(12 / px, 44, (pitch * 0.92) / (0.6 * Math.max(name.length, 1)));
            return (
              <g key={runKey(index, number)} className="chip-words__pin">
                <text
                  x={pin.x + pin.width / 2}
                  y={below ? pin.y + pin.height + size : pin.y - size * 0.3}
                  fontSize={size}
                >
                  {name}
                </text>
                <text
                  x={pin.x + pin.width / 2}
                  y={pin.y + pin.height / 2 + 7}
                  fontSize={20}
                  className="chip-words__number"
                >
                  {number}
                </text>
              </g>
            );
          }),
        )}
      </g>
    );
  },
  (before, after) =>
    before.plan === after.plan &&
    before.px === after.px &&
    sameCover(before.taken, after.taken, after.px),
);

/** What is lit while something is pointed at: a pin's whole run and the metal on the die it is one piece with, or a part, and what either works with. */
const FineLights = memo(function FineLights({
  plan,
  metals,
  hovered,
}: {
  readonly plan: ChipPlan;
  readonly metals: readonly (TracedDie | undefined)[];
  readonly hovered: string | undefined;
}) {
  const outlined = (ids: readonly string[], className: string) =>
    ids.flatMap((id) => {
      const part = plan.parts.find((each) => each.id === id);
      return part === undefined
        ? []
        : [<path key={id} d={outlineOf(part.boxes)} className={className} />];
    });
  if (hovered?.startsWith(PART) === true) {
    const part = plan.parts.find((each) => PART + each.id === hovered);
    return (
      part && (
        <g className={`die-lights tone--${part.tone}`} aria-hidden="true">
          {outlined(part.joined, "die-lights__joined")}
          {outlined([part.id], "die-lights__part")}
        </g>
      )
    );
  }
  if (hovered?.startsWith(RUN) !== true) {
    return null;
  }
  return plan.chips.map((chip, index) => {
    const run = chip.package.pins.find(({ number }) => runKey(index, number) === hovered);
    const metal = run && metals[index]?.pads[run.number - 1];
    return (
      run && (
        <g
          key={String(chip.package.die.x)}
          className={`die-lights tone--${chip.tone}`}
          aria-hidden="true"
        >
          {metal !== undefined && metal !== "" && (
            <path
              d={metal}
              transform={chip.placed.transform}
              fillRule="evenodd"
              className="die-lights__metal"
            />
          )}
          {outlined(chip.serves[run.number] ?? [], "die-lights__joined")}
          <path d={runPath(run)} strokeWidth={PACKAGE.leadWidth} className="die-lights__run" />
        </g>
      )
    );
  });
});

/** What the selected cycle put on the pins: a lit pin is high. */
function PinLevels({
  plan,
  levels,
}: {
  readonly plan: ChipPlan;
  readonly levels: readonly Levels[];
}) {
  return (
    <g aria-hidden="true" className="pin-levels">
      {plan.chips.map((chip, index) =>
        chip.package.pins.map(({ number, pin, pad }) => {
          const level = levels[index]?.get(number);
          return (
            level !== undefined && (
              <g
                key={runKey(index, number)}
                className={`tone--${chip.tone} ${level ? "pin-levels--high" : "pin-levels--low"}`}
              >
                <rect {...pin} />
                <rect {...pad} />
              </g>
            )
          );
        }),
      )}
    </g>
  );
}

interface ChipDrawingProps<Id extends string> {
  readonly plan: ChipPlan;
  readonly die: Die<Id>;
  /** What the drawing shows, for assistive technology. */
  readonly label: string;
  /** What the selected cycle put on each chip's pins, where it is known. */
  readonly levels: readonly Levels[] | undefined;
  readonly opened: OpenedView;
  readonly tips: PartTooltip;
}

/**
 * A chip opened: its package cut open on its die, whose units glow with the
 * frame's use of them, are lit when the selected cycle used them, and on a
 * click keep their drawer open; every part, pin, lead and pad explains itself on hover.
 */
export function ChipDrawing<Id extends string>({
  plan,
  die,
  label,
  levels,
  opened: { frameRef, view, onView, px },
  tips: { hovered, held, partProps, explain, hide, hold },
}: ChipDrawingProps<Id>) {
  const svgRef = useRef<SVGSVGElement>(null);
  const panZoom = usePanZoom(svgRef, view, onView, CHIP_FURTHEST);
  const metals = useMetals(plan);

  // The fine parts are drawn once, so what they call is kept here.
  const holdRef = useRef<(unit: string, element: Element) => void>(() => undefined);
  useEffect(() => {
    holdRef.current = (unit, element) => {
      const block = die.blocks.find(({ id }) => id === unit);
      if (block !== undefined) {
        hold(unitKey(unit), block.info, element);
      }
    };
  });
  const [onUnit] = useState(() => (unit: string, element: Element) => {
    holdRef.current(unit, element);
  });

  const words = die.blocks.map((block) => ({
    block,
    words: wordsFor(block, block.title, block.lines, px),
  }));
  const viewBox = `0 0 ${String(plan.width)} ${String(plan.height)}`;
  return (
    <div ref={frameRef} className="opened">
      <div className="opened__ground" data-zoom-ground="" />
      <div className="opened__layer">
        <svg
          viewBox={viewBox}
          aria-hidden="true"
          className={panZoom.className}
          style={panZoom.style}
        >
          <PackageArt plan={plan} metals={metals} />
        </svg>
      </div>
      <div className="opened__layer">
        <svg
          ref={svgRef}
          viewBox={viewBox}
          role="group"
          aria-label={label}
          className={`opened__live ${panZoom.className}`}
          style={{ ...panZoom.style, "--px": px } as CSSProperties}
        >
          <DieGround plan={plan} explain={explain} hide={hide} />
          {die.blocks.map((block) => {
            const key = unitKey(block.id);
            const classes = [
              "die-unit",
              `tone--${block.tone}`,
              block.lit && "die-unit--lit",
              hovered === key && "die-unit--hovered",
              held === key && "die-unit--held",
            ].filter((name) => name !== false);
            return (
              <g
                key={block.id}
                {...partProps(key, block.info)}
                {...activation((element) => {
                  hold(key, block.info, element);
                })}
                className={classes.join(" ")}
                style={{ "--heat": block.heat } as CSSProperties}
                role="button"
                tabIndex={0}
                aria-label={`${block.title}${block.lines.length > 0 ? `: ${block.lines.join(", ")}` : ""}`}
                aria-pressed={held === key}
                data-block={block.id}
              >
                <path d={outlineOf(piecesOf(block))} />
              </g>
            );
          })}
          <Dividers plan={plan} px={px} />
          <FineParts plan={plan} explain={explain} hide={hide} onUnit={onUnit} />
          {levels !== undefined && <PinLevels plan={plan} levels={levels} />}
          <FineLights plan={plan} metals={metals} hovered={hovered} />
          <FineWords
            plan={plan}
            px={px}
            taken={words.flatMap((each) => (each.words === undefined ? [] : [coverOf(each.words)]))}
          />
          <g aria-hidden="true" className="chip-words">
            {words.map(
              ({ block, words: laid }) =>
                laid && (
                  <g
                    key={block.id}
                    className={`tone--${block.tone}${block.lit ? " chip-words--lit" : ""}`}
                  >
                    <WordsOn words={laid} kind="unit" />
                  </g>
                ),
            )}
          </g>
        </svg>
      </div>
    </div>
  );
}
