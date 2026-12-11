import { describe, expect, it } from "vitest";
import { lengthOf, octilinear, pathOf, type Point } from "./board-trace";

describe("octilinear", () => {
  const angles = (points: readonly Point[]) =>
    points.slice(1).map((point, index) => {
      const start = points[index] ?? point;
      return (Math.atan2(point[1] - start[1], point[0] - start[0]) * 180) / Math.PI;
    });

  it("routes every leg at a multiple of 45°", () => {
    const routed = octilinear([
      [0, 0],
      [10, 1],
      [17, 9],
      [17.5, 20],
      [5, 32],
    ]);
    for (const angle of angles(routed)) {
      expect(Math.abs(angle / 45 - Math.round(angle / 45))).toBeLessThan(1e-9);
    }
  });

  it("keeps each leg on the track it follows, turning it about its middle", () => {
    // A track across at y = 1, then down at x = 10, traced a little crooked.
    const routed = octilinear([
      [0, 0.8],
      [10, 1.2],
      [10.2, 20],
    ]);
    expect(routed).toHaveLength(3);
    expect(routed[0]?.[1]).toBeCloseTo(1);
    expect(routed[1]?.[0]).toBeCloseTo(10.1);
    expect(routed[1]?.[1]).toBeCloseTo(1);
    expect(routed[2]?.[0]).toBeCloseTo(10.1);
  });

  it("makes legs that turn the same way one leg", () => {
    expect(
      octilinear([
        [0, 0],
        [5, 0.2],
        [10, 0],
        [15, 5],
      ]),
    ).toHaveLength(3);
  });

  it("joins nearly parallel legs at their bend rather than far beyond it", () => {
    const routed = octilinear([
      [0, 0],
      [10, 0],
      [20, 3],
    ]);
    for (const point of routed) {
      expect(point[0]).toBeLessThanOrEqual(20.5);
    }
  });
});

describe("pathOf and lengthOf", () => {
  it("draws a polyline as moves and lines, closed if asked", () => {
    const points: Point[] = [
      [0, 0],
      [3, 4],
      [3, 10],
    ];
    expect(pathOf(points)).toBe("M0 0L3 4L3 10");
    expect(pathOf(points, true)).toBe("M0 0L3 4L3 10Z");
    expect(lengthOf(points)).toBe(11);
  });
});
