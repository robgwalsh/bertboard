"""The copper: broad pours as the outlines of their areas, narrow tracks as centrelines.

Broad copper is drawn as pours, the outlines of its areas; narrow copper is
thinned to centrelines and walked into polylines between its ends and
junctions, joined again where the white printing cuts them.
"""

from typing import Any

import cv2
import numpy as np
from skimage.morphology import remove_small_objects, skeletonize

from .skeleton import walk


def split(copper: np.ndarray, t: dict[str, Any]) -> tuple[np.ndarray, np.ndarray]:
    """The copper as its broad pours and its narrow tracks. A pour's core is
    what is left of the copper after an opening as wide as pour_width; the
    pour is the copper round that core, out to the copper's own edge, so
    its outline is the photograph's and not the opening's rounded one."""
    disc = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (t["pour_width"], t["pour_width"]))
    core = cv2.morphologyEx(copper.astype(np.uint8), cv2.MORPH_OPEN, disc).astype(bool)
    core = remove_small_objects(core, max_size=t["min_pour"])
    reach = t["pour_width"] // 2 + 2
    near = cv2.dilate(core.astype(np.uint8), np.ones((reach, reach), np.uint8)).astype(bool)
    pour = copper & near
    pour = cv2.morphologyEx(pour.astype(np.uint8), cv2.MORPH_OPEN, np.ones((5, 5), np.uint8)).astype(bool)
    margin = cv2.dilate(pour.astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool)
    return pour, copper & ~margin


def outlines(mask: np.ndarray, min_hole: float, simplify: float) -> list[list[np.ndarray]]:
    """Each of a mask's areas as its outline and then the holes in it of at
    least min_hole square pixels, simplified to within simplify pixels; an
    area smaller than that, or that simplifies away, is a speck, left out."""
    contours, hierarchy = cv2.findContours(
        mask.astype(np.uint8), cv2.RETR_CCOMP, cv2.CHAIN_APPROX_SIMPLE
    )
    if hierarchy is None:
        return []
    shapes = []
    for index, (_, _, child, parent) in enumerate(hierarchy[0]):
        if parent != -1 or cv2.contourArea(contours[index]) < min_hole:
            continue
        rings = [contours[index]]
        while child != -1:
            if cv2.contourArea(contours[child]) >= min_hole:
                rings.append(contours[child])
            child = hierarchy[0][child][0]
        simplified = [cv2.approxPolyDP(ring, simplify, True).reshape(-1, 2) for ring in rings]
        if len(simplified[0]) >= 3:
            shapes.append([ring for ring in simplified if len(ring) >= 3])
    return shapes


def traces(tracks: np.ndarray, t: dict[str, Any]) -> list[np.ndarray]:
    """The tracks as simplified polylines. A closed loop has no end to start
    from, and is a pad's ring rather than a track, so it is left out."""
    lines = []
    for path in walk(skeletonize(tracks)):
        if len(path) < t["min_trace"]:
            continue
        points = np.array(path, np.float32).reshape(-1, 1, 2)
        lines.append(cv2.approxPolyDP(points, t["simplify"], False).reshape(-1, 2).round().astype(int))
    return lines


def under_ink(pour: np.ndarray, strokes: np.ndarray) -> np.ndarray:
    """A pour carried on under the printing on it. The copper under ink cannot
    be seen, so the pour stops short of each stroke, and every letter printed
    on it would be ringed in bare board; it is taken to run on beneath them."""
    near_ink = cv2.dilate(strokes, np.ones((5, 5), np.uint8))
    near_pour = cv2.dilate(pour.astype(np.uint8), np.ones((9, 9), np.uint8))
    return pour | (near_ink & near_pour).astype(bool)


def bridge(lines: list[np.ndarray], hidden: np.ndarray, max_bridge: float, turn: float = 0.64,
           cover: float = 0.6) -> list[np.ndarray]:
    """Lines something cuts, joined again across it: an end is joined to the
    nearest end of another line within max_bridge pixels if both point at
    each other (the cosine of the turn at least `turn`, 50 degrees by
    default) and the way between them lies at least `cover` over `hidden`,
    the mask of what cuts them. Each end is joined at most once."""
    height, width = hidden.shape

    def over(a: np.ndarray, b: np.ndarray) -> float:
        count = max(int(np.hypot(*(b - a))), 1)
        xs = np.clip(np.round(np.linspace(a[0], b[0], count)).astype(int), 0, width - 1)
        ys = np.clip(np.round(np.linspace(a[1], b[1], count)).astype(int), 0, height - 1)
        return float(hidden[ys, xs].mean())

    # Every end: its line, which end, where it is and which way it points.
    ends = []
    for index, line in enumerate(lines):
        if len(line) < 2:
            continue
        for last in (False, True):
            point, before = (line[-1], line[-2]) if last else (line[0], line[1])
            heading = (point - before) / max(float(np.hypot(*(point - before))), 1e-9)
            ends.append((index, last, point.astype(float), heading))

    pairs = []
    for a, (line_a, _, point_a, heading_a) in enumerate(ends):
        for b, (line_b, _, point_b, heading_b) in enumerate(ends):
            if b <= a or line_a == line_b:
                continue
            gap = point_b - point_a
            distance = float(np.hypot(*gap))
            if not 3 <= distance <= max_bridge:
                continue
            way = gap / distance
            if float(np.dot(heading_a, way)) < turn or float(np.dot(heading_b, -way)) < turn:
                continue
            if over(point_a, point_b) < cover:
                continue
            pairs.append((distance, a, b))

    joined: dict[int, int] = {}
    for _, a, b in sorted(pairs):
        if a not in joined and b not in joined:
            joined[a] = b
            joined[b] = a

    # Chain the lines through their joins, each chain one polyline.
    used = [False] * len(lines)
    end_of = {(ends[e][0], ends[e][1]): e for e in range(len(ends))}
    result = []
    for index, line in enumerate(lines):
        if used[index]:
            continue
        # Walk back to the chain's first line, then forward through it.
        first, first_reversed = index, False
        seen = {index}
        while True:
            start_end = end_of.get((first, not first_reversed))
            if start_end is None or start_end not in joined:
                break
            other = ends[joined[start_end]]
            if other[0] in seen:
                break
            seen.add(other[0])
            first, first_reversed = other[0], not other[1]
        chain: list[np.ndarray] = []
        current, reverse = first, first_reversed
        while current is not None and not used[current]:
            used[current] = True
            points = lines[current][::-1] if reverse else lines[current]
            chain.extend(points)
            exit_end = end_of.get((current, not reverse))
            if exit_end is None or exit_end not in joined:
                break
            nxt = ends[joined[exit_end]]
            current, reverse = nxt[0], nxt[1]
        if len(chain) >= 2:
            result.append(np.array(chain, int))
    return result
