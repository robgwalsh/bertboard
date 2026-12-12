"""The printing's graphics: what is printed that is not a label.

Outlines, symbols and marks are printed with an even stroke, so they are
traced along their strokes' centrelines and drawn all as wide as the ink's
median. A photograph shows the ink unevenly, so the centrelines are cleaned
into what a plotter draws: legs near 0, 45 or 90 degrees are made exactly so,
about their middles, and meet at corners; runs that lie along a circle are
drawn as that circle, or the arc of it they cover. Solder shines as white
as ink; whatever touches solder is left out.
"""

import math
from typing import Any

import cv2
import numpy as np
from scipy.ndimage import binary_fill_holes
from skimage.morphology import skeletonize

from .geometry import cross, snap
from .skeleton import walk

Points = np.ndarray


def off_solder(ink_mask: np.ndarray, solder_mask: np.ndarray, reach: int, narrow: int, hole: int) -> np.ndarray:
    """The ink, less what lies within `reach` pixels of solder: printing
    keeps clear of the pads, so white there is the solder's shine. Solder's
    colour can be the ink's too (its soft edges, or a gold legend's), so only
    solder at least `narrow` pixels across counts, once a ring round a hole
    of up to `hole` pixels (a pad's) is filled to the disc it is."""
    solder_mask = solder_mask.astype(bool)
    holes = binary_fill_holes(solder_mask) & ~solder_mask
    count, labels, stats, _ = cv2.connectedComponentsWithStats(holes.astype(np.uint8))
    small = stats[:, cv2.CC_STAT_AREA] <= hole
    small[0] = False
    filled = (solder_mask | small[labels]).astype(np.uint8)
    disc = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (narrow,) * 2)
    blobs = cv2.morphologyEx(filled, cv2.MORPH_OPEN, disc)
    near = cv2.dilate(blobs, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * reach + 1,) * 2))
    return ink_mask.astype(np.uint8) & (1 - near)


def off_pads(ink_mask: np.ndarray, pads: list[tuple[int, int]], radius: float) -> np.ndarray:
    """The ink, less the pieces at least half within `radius` pixels of a
    pad's middle: the shine on the rim of its solder, which lies past the
    solder's own colour. Printing that only passes a pad is longer, kept."""
    on_pads = np.zeros(ink_mask.shape, np.uint8)
    for x, y in pads:
        cv2.circle(on_pads, (int(x), int(y)), round(radius), 1, -1)
    count, labels, stats, _ = cv2.connectedComponentsWithStats(ink_mask.astype(np.uint8), connectivity=8)
    shine = 2 * np.bincount(labels[on_pads.astype(bool)], minlength=count) >= stats[:, cv2.CC_STAT_AREA]
    shine[0] = False
    return (ink_mask.astype(bool) & ~shine[labels]).astype(ink_mask.dtype)


def off_parts(ink_mask: np.ndarray, bodies: np.ndarray, reach: int, shortest: int, gap: int) -> np.ndarray:
    """The ink, less the scraps a part leaves of what is printed under it: a
    mark within `reach` pixels of a part's body and under `shortest` pixels
    long and tall is the end of a symbol or an outline that the part hides
    the rest of, and drawn alone it is a stray mark beside the part. A
    longer one is an outline that shows for most of its length, kept. A mark
    is the pieces of ink within `gap` pixels of each other, as a capacitor's
    symbol is two pieces: printed whole beside its part, each half is short,
    and taken alone both were once left out."""
    near = cv2.dilate(bodies.astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * reach + 1,) * 2))
    joined = cv2.dilate(ink_mask.astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (gap + 1,) * 2))
    count, labels, stats, _ = cv2.connectedComponentsWithStats(joined, connectivity=8)
    labels = labels * ink_mask.astype(bool)
    touches = np.zeros(count, bool)
    touches[np.unique(labels[near.astype(bool)])] = True
    scrap = touches & (np.maximum(stats[:, cv2.CC_STAT_WIDTH], stats[:, cv2.CC_STAT_HEIGHT]) - gap < shortest)
    scrap[0] = False
    return (ink_mask.astype(bool) & ~scrap[labels]).astype(ink_mask.dtype)


def _centrelines(ink_mask: np.ndarray, t: dict[str, Any]) -> list[Points]:
    """The ink's centrelines as polylines: whole pieces, loops and dots, but
    not the spurs thinning leaves at a stroke's corners, short pieces with a
    free end."""
    skeleton = skeletonize(ink_mask.astype(bool))
    neighbours = cv2.filter2D(skeleton.astype(np.uint8), -1, np.ones((3, 3), np.uint8)) - skeleton
    lines = []
    for path in walk(skeleton, whole=True):
        free = [neighbours[y, x] == 1 for x, y in (path[0], path[-1])]
        if 1 < len(path) < t["silk_spur"] and any(free):
            continue
        lines.append(np.array(path, float))
    return lines


def circle_through(points: Points) -> tuple[float, float, float, float]:
    """The circle that best fits the points (least squares, Kåsa's method):
    its middle, radius, and the points' mean distance from it."""
    x, y = points[:, 0], points[:, 1]
    a = np.stack([x, y, np.ones_like(x)], 1)
    b = x * x + y * y
    (cx2, cy2, c), *_ = np.linalg.lstsq(a, b, rcond=None)
    cx, cy = cx2 / 2, cy2 / 2
    radius = math.sqrt(max(c + cx * cx + cy * cy, 0.0))
    residual = float(np.abs(np.hypot(x - cx, y - cy) - radius).mean())
    return float(cx), float(cy), radius, residual


def _swept(points: Points, cx: float, cy: float) -> tuple[float, float]:
    """The angle a run starts at round a middle, and how far it turns (signed), in radians."""
    angles = np.unwrap(np.arctan2(points[:, 1] - cy, points[:, 0] - cx))
    return float(angles[0]), float(angles[-1] - angles[0])


def as_arc(points: Points, t: dict[str, Any]) -> Points | None:
    """The run drawn as the circle, or arc of one, it lies along, sampled
    every few degrees; None if it does not lie along one: too few points,
    too straight, too far from the circle, or turning too little. A run
    that is two legs and a corner is a corner, however well a small circle
    fits its rounded bend: a footprint's corner marks were once drawn as
    curls."""
    if len(points) < 8:
        return None
    if len(cv2.approxPolyDP(points.astype(np.float32).reshape(-1, 1, 2), t["silk_simplify"], False)) <= 3:
        return None
    cx, cy, radius, residual = circle_through(points)
    low, high = t["silk_radius"]
    if not low <= radius <= high or residual > t["silk_round"]:
        return None
    start, turn = _swept(points, cx, cy)
    closed = bool(np.hypot(*(points[0] - points[-1])) <= 2.0)
    if closed or abs(turn) > 1.9 * math.pi:
        start, turn = 0.0, 2 * math.pi
    if abs(turn) < math.radians(t["silk_arc"]):
        return None
    count = max(3, int(math.ceil(abs(math.degrees(turn)) / 6)) + 1)
    angles = start + turn * np.linspace(0.0, 1.0, count)
    return np.stack([cx + radius * np.cos(angles), cy + radius * np.sin(angles)], 1)


def straightened(points: Points, t: dict[str, Any]) -> Points:
    """The run simplified to its legs, each turned to 0, 45 or 90 degrees
    about its middle where it is near one, consecutive legs meeting where
    they cross (if that is near their old corner)."""
    legs = cv2.approxPolyDP(points.astype(np.float32).reshape(-1, 1, 2), t["silk_simplify"], False).reshape(-1, 2)
    legs = legs.astype(float)
    if len(legs) < 2 or np.hypot(*(legs[-1] - legs[0])) == 0 and len(legs) == 2:
        return legs
    middles = (legs[:-1] + legs[1:]) / 2
    directions = [snap(b - a, t["silk_snap"]) for a, b in zip(legs[:-1], legs[1:])]
    halves = [float(np.hypot(*(b - a))) / 2 for a, b in zip(legs[:-1], legs[1:])]
    result = [middles[0] - directions[0] * halves[0]]
    for i in range(1, len(directions)):
        corner = cross(middles[i - 1], directions[i - 1], middles[i], directions[i])
        if corner is not None and np.hypot(*(corner - legs[i])) <= t["silk_corner"]:
            result.append(corner)
        else:
            result.append(middles[i - 1] + directions[i - 1] * halves[i - 1])
            result.append(middles[i] - directions[i] * halves[i])
    result.append(middles[-1] + directions[-1] * halves[-1])
    return np.array(result)


def graphics(ink_mask: np.ndarray, t: dict[str, Any]) -> list[Points]:
    """The printing's graphics, cleaned: each centreline drawn as an arc
    where it lies along a circle, else straightened; scraps shorter than
    silk_scrap pixels are left out, but not dots, which marks print."""
    shapes = []
    for line in _centrelines(ink_mask, t):
        length = float(np.hypot(*np.diff(line, axis=0).T).sum()) if len(line) > 1 else 0.0
        if 0 < length < t["silk_scrap"]:
            continue
        if len(line) == 1:
            shapes.append(np.vstack([line, line]))
            continue
        shape = as_arc(line, t)
        shapes.append(straightened(line, t) if shape is None else shape)
    return [np.round(shape, 1) for shape in shapes]
