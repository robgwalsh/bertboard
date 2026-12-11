import { useRef, type CSSProperties } from "react";
import { WORDS, type Die, type DieBlock } from "../../views/dies/die";
import type { FloorPlan } from "../../views/dies/floorplan";
import { zoomStart, type ZoomStart } from "../../views/hardware-zoom";
import { viewedStart, type View } from "../../views/pan-zoom";
import { DieArt, DieParts } from "./DieArt";
import { usePanZoom } from "./use-pan-zoom";
import { activation, type PartProps } from "./use-part-tooltip";

interface DieViewProps<Id extends string> {
  readonly die: Die<Id>;
  /** What the drawing shows, for assistive technology. */
  readonly label: string;
  /** The block whose registers are shown. */
  readonly focused: Id | undefined;
  /** Opens `block`: shows its registers, or zooms into it; `start` is its place in the drawing. */
  readonly onOpen: (block: DieBlock<Id>, start: ZoomStart) => void;
  readonly partProps: PartProps;
  readonly hovered: string | undefined;
  /** The die's floor plan, drawn around and under the blocks, if it is drawn as one. */
  readonly plan?: FloorPlan | undefined;
  /** How far in the drawing is zoomed, and where. */
  readonly view: View;
  readonly onView: (view: View) => void;
}

/**
 * A chip drawn as its functional blocks: each glows with the frame's use of
 * it, is lit when the selected cycle used it, explains itself on hover and
 * focus, and opens on a click.
 */
export function DieView<Id extends string>({
  die,
  label,
  focused,
  onOpen,
  partProps,
  hovered,
  plan,
  view,
  onView,
}: DieViewProps<Id>) {
  const svgRef = useRef<SVGSVGElement>(null);
  const panZoom = usePanZoom(svgRef, view, onView);
  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${String(die.width)} ${String(die.height)}`}
      role="group"
      aria-label={label}
      className={`${plan === undefined ? "xray__svg die" : "xray__svg die die--floorplan"} ${panZoom.className}`}
      style={panZoom.style}
    >
      {plan !== undefined && <DieArt plan={plan} />}
      {die.blocks.map((block) => {
        const key = `block:${block.id}`;
        const classes = [
          "xray__chip",
          "die__block",
          `tone--${block.tone}`,
          block.lit && "xray__chip--lit",
          hovered === key && "xray__chip--hovered",
          focused === block.id && "die__block--focused",
        ].filter((name) => name !== false);
        return (
          <g
            key={block.id}
            {...partProps(key, block.info)}
            {...activation(() => {
              onOpen(block, viewedStart(zoomStart(block, die.width, die.height), view));
            })}
            className={classes.join(" ")}
            style={{ "--heat": block.heat } as CSSProperties}
            role="button"
            tabIndex={0}
            aria-label={`${block.title}${block.lines.length > 0 ? `: ${block.lines.join(", ")}` : ""}`}
            aria-pressed={block.opens ? undefined : focused === block.id}
            data-block={block.id}
          >
            <rect x={block.x} y={block.y} width={block.width} height={block.height} rx="3" />
            <rect
              x={block.x + 1}
              y={block.y + block.height - 5}
              width={Math.max(0, block.width - 2)}
              height="4"
              className="die__heat"
            />
            <text x={block.x + WORDS.left} y={block.y + WORDS.title} className="xray__title">
              {block.title}
            </text>
            {block.lines.map((line, index) => (
              <text
                key={line}
                x={block.x + WORDS.left}
                y={block.y + WORDS.line + index * WORDS.stride}
                className="xray__detail die__line"
              >
                {line}
              </text>
            ))}
          </g>
        );
      })}
      {plan !== undefined && <DieParts plan={plan} />}
    </svg>
  );
}
