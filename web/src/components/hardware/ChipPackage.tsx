import {
  DIMPLE_INSET,
  DIMPLE_RADIUS,
  letteringOf,
  notchPath,
  pinsPath,
  type ChipShape,
} from "../../views/motherboard";

/** How far a package's part number stands in from its right end. */
const MARKING_INSET = 8;

/** A package's moulding: its ejector-pin dimples at its foot, and its part number small in the top corner, clear of the title. */
function Marking({ shape, marking }: { readonly shape: ChipShape; readonly marking: string }) {
  const bottom = shape.y + shape.height;
  return (
    <>
      {[shape.x + DIMPLE_INSET.x, shape.x + shape.width - DIMPLE_INSET.x].map((x) => (
        <circle
          key={x}
          cx={x}
          cy={bottom - DIMPLE_INSET.y}
          r={DIMPLE_RADIUS}
          className="mobo__dimple"
        />
      ))}
      <text x={shape.x + shape.width - MARKING_INSET} y={shape.y + 12} className="mobo__marking">
        {marking}
      </text>
    </>
  );
}

/** A chip on the board: its pins, its body, the notch at its end, and its name and details lettered to fit. */
export function ChipPackage({ shape }: { readonly shape: ChipShape }) {
  const middle = shape.x + shape.width / 2;
  const lettering = letteringOf(shape);
  return (
    <>
      <path d={pinsPath(shape)} className="mobo__pins" />
      <rect x={shape.x} y={shape.y} width={shape.width} height={shape.height} rx="3" />
      {shape.square !== true && <path d={notchPath(shape)} className="mobo__notch" />}
      <text
        x={middle}
        y={shape.y + lettering.title.y}
        textAnchor="middle"
        className={shape.big === true ? "xray__title xray__title--big" : "xray__title"}
        style={{ fontSize: lettering.title.size }}
      >
        {shape.title}
      </text>
      {shape.details.map((detail, index) => {
        const line = lettering.details[index];
        return (
          line !== undefined && (
            <text
              key={detail}
              x={middle}
              y={shape.y + line.y}
              textAnchor="middle"
              className="xray__detail"
              style={{ fontSize: line.size }}
            >
              {detail}
            </text>
          )
        );
      })}
      {shape.marking !== undefined && <Marking shape={shape} marking={shape.marking} />}
    </>
  );
}
