import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { mapAsm, nodeTiles, parseNodes, pathTiles } from "./map";

const require = createRequire(import.meta.url);

function packageNodes(): ReturnType<typeof parseNodes> {
  const path = require.resolve("shooterland/assets/levels/map-nodes.json");
  return parseNodes(JSON.parse(readFileSync(path, "utf8")));
}

describe("map.s", () => {
  it("is generated from the package's map nodes", async () => {
    await expect(mapAsm(packageNodes())).toMatchFileSnapshot("../../../../games/shooterland/map.s");
  });

  it("gives each of the 25 levels a spot of its own", () => {
    const spots = nodeTiles(packageNodes());
    expect(spots).toHaveLength(25);
    for (const [i, a] of spots.entries()) {
      for (const b of spots.slice(i + 1)) {
        const apart = Math.abs(a.column - b.column) >= 2 || Math.abs(a.row - b.row) >= 2;
        expect(apart).toBe(true);
      }
    }
  });

  it("keeps the path's dots off the spots", () => {
    const nodes = packageNodes();
    const spots = nodeTiles(nodes);
    for (const dot of pathTiles(nodes)) {
      const onSpot = spots.some((s) => {
        const dx = dot.column - s.column;
        const dy = dot.row - s.row;
        return dx >= 0 && dx <= 1 && dy >= 0 && dy <= 1;
      });
      expect(onSpot).toBe(false);
    }
  });
});
