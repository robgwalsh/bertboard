import { useRef, type CSSProperties } from "react";
import { WORDS, type Die } from "../../views/dies/die";
import type { FloorPlan } from "../../views/dies/floorplan";
import { type View } from "../../views/pan-zoom";
import { DieArt, DieParts } from "./DieArt";
import { unitKey } from "./LiveDetails";
import { usePanZoom } from "./use-pan-zoom";
import { activation, type PartTooltip } from "./use-part-tooltip";

interface DieViewProps<Id extends string> {
  readonly die: Die<Id>;
  /** What the drawing shows, for assistive technology. */
  readonly label: string;
  readonly tips: PartTooltip;
  /** The die's floor plan, drawn around and under the blocks. */
  readonly plan: FloorPlan;
  /** How far in the drawing is zoomed, and where. */
  readonly view: View;
  readonly onView: (view: View) => void;
}

/**
 * A chip drawn as its functional blocks: each glows with the frame's use of
 * it, is lit when the selected cycle used it, explains itself on hover and
 * focus, and on a click keeps its drawer open.
 */
export function DieView<Id extends string>({
  die,
  label,
  plan,
  view,
  onView,
  tips: { hovered, held, partProps, hold },
}: DieViewProps<Id>) {
  const svgRef = useRef<SVGSVGElement>(null);
  const panZoom = usePanZoom(svgRef, view, onView);
  return (
    <svg
      ref={svgRef}
      data-zoom-body=""
      viewBox={`0 0 ${String(die.width)} ${String(die.height)}`}
      role="group"
      aria-label={label}
      className={`xray__svg die die--floorplan ${panZoom.className}`}
      style={panZoom.style}
    >
      <DieArt plan={plan} />
      {die.blocks.map((block) => {
        const key = unitKey(block.id);
        const classes = [
          "xray__chip",
          "die__block",
          `tone--${block.tone}`,
          block.lit && "xray__chip--lit",
          hovered === key && "xray__chip--hovered",
          held === key && "die__block--held",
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
      <DieParts plan={plan} />
    </svg>
  );
}
