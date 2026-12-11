import type { Box } from "../../views/dies/die";

/** A connector's moulding: the blocks at its ends and the lip along its foot. */
export function ConnectorBody({ box }: { readonly box: Box }) {
  const foot = box.y + box.height - 5;
  return (
    <>
      <rect {...box} rx="3" className="mobo__connector" />
      {[box.x + 4, box.x + box.width - 10].map((x) => (
        <rect
          key={x}
          x={x}
          y={box.y + 6}
          width={6}
          height={box.height - 12}
          rx="1"
          className="mobo__connector-end"
        />
      ))}
      <path
        d={`M${String(box.x + 4)} ${String(foot)}H${String(box.x + box.width - 4)}`}
        className="mobo__connector-lip"
      />
    </>
  );
}
