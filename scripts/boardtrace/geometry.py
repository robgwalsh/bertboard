"""Cleaning traced shapes into what a drawing office draws: straight legs at
0, 45 or 90 degrees where the photograph's edge is near one, meeting at
corners. Shared by the printing's graphics and the outlines of bare metal.
"""

import math

import cv2
import numpy as np

Points = np.ndarray


def snap(direction: np.ndarray, tolerance: float) -> np.ndarray:
    """The direction, as a unit vector, turned to the nearest multiple of 45 degrees if within `tolerance` degrees of one."""
    angle = math.atan2(direction[1], direction[0])
    step = math.pi / 4
    nearest = round(angle / step) * step
    if abs(angle - nearest) > math.radians(tolerance):
        return direction / max(float(np.hypot(*direction)), 1e-9)
    return np.array([math.cos(nearest), math.sin(nearest)])


def cross(a: np.ndarray, da: np.ndarray, b: np.ndarray, db: np.ndarray) -> np.ndarray | None:
    """Where the line through a along da crosses the line through b along db; None if they are parallel."""
    det = da[0] * db[1] - da[1] * db[0]
    if abs(det) < 1e-6:
        return None
    s = ((b[0] - a[0]) * db[1] - (b[1] - a[1]) * db[0]) / det
    return a + s * da


def _is_snapped(direction: np.ndarray) -> bool:
    angle = math.atan2(direction[1], direction[0]) / (math.pi / 4)
    return abs(angle - round(angle)) < 1e-9


def _flattened(points: Points, tolerance: float, bump: float) -> Points:
    """The closed outline without its bumps: where two legs at least `bump`
    long lie along one line (within `tolerance` degrees of 0, 45 or 90
    degrees, and `bump` pixels of each other) with a few short legs between
    them that stray at most `bump` pixels from it, over at most four times
    that, the short legs are left out and the two become one."""
    changed = True
    while changed and len(points) > 4:
        changed = False
        count = len(points)
        for i in range(count):
            a, b = points[i], points[(i + 1) % count]
            direction = snap(b - a, tolerance)
            if not _is_snapped(direction) or np.hypot(*(b - a)) < bump:
                continue
            normal = np.array([-direction[1], direction[0]])
            for gap in range(2, min(7, count - 1)):
                c, e = points[(i + gap) % count], points[(i + gap + 1) % count]
                if not np.allclose(snap(e - c, tolerance), direction) or np.hypot(*(e - c)) < bump:
                    continue
                between = points[[(i + k) % count for k in range(1, gap + 1)]]
                span = float(direction @ (c - b))
                if np.abs((between - a) @ normal).max() <= bump and 0 <= span <= 4 * bump:
                    drop = {(i + k) % count for k in range(1, gap + 1)}
                    points = points[[k for k in range(count) if k not in drop]]
                    changed = True
                break
            if changed:
                break
    return points


def squared_ring(ring: Points, simplify: float, tolerance: float, merge: float, corner: float, bump: float) -> Points:
    """A closed outline simplified to within `simplify` pixels into legs,
    without its bumps (`_flattened`); each leg within `tolerance` degrees of 0, 45 or 90 is made so, and runs
    of such legs in one direction whose lines are within `merge` pixels of
    each other become one straight leg, their length-weighted mean; then
    consecutive legs meet where their lines cross, if that is within
    `corner` pixels of where they met, and otherwise keep a short jog."""
    points = cv2.approxPolyDP(ring.astype(np.float32).reshape(-1, 1, 2), simplify, True).reshape(-1, 2).astype(float)
    points = _flattened(points, tolerance, bump)
    if len(points) < 3:
        return points
    starts, ends = points, np.roll(points, -1, axis=0)
    directions = [snap(b - a, tolerance) for a, b in zip(starts, ends)]
    lengths = [float(np.hypot(*(b - a))) for a, b in zip(starts, ends)]
    middles = (starts + ends) / 2

    def joins(i: int, j: int) -> bool:
        """Whether leg j carries on leg i's straight line."""
        same = _is_snapped(directions[i]) and np.allclose(directions[i], directions[j])
        normal = np.array([-directions[i][1], directions[i][0]])
        return bool(same and abs(float(normal @ (middles[j] - middles[i]))) <= merge)

    count = len(points)
    first = next((i for i in range(count) if not joins(i - 1, i)), None)
    if first is None:
        return points
    # Each leg after merging: a point on its line, its direction, and the
    # corner it starts from.
    legs: list[tuple[np.ndarray, np.ndarray, np.ndarray]] = []
    i = first
    while not legs or i % count != first:
        run = [i % count]
        while (i + 1) % count != first and joins(i % count, (i + 1) % count):
            i += 1
            run.append(i % count)
        weights = np.array([lengths[k] for k in run])
        middle = (middles[run] * weights[:, None]).sum(0) / max(float(weights.sum()), 1e-9)
        legs.append((middle, directions[run[0]], points[run[0]]))
        i += 1
    result = []
    for index, (middle_b, db, was) in enumerate(legs):
        middle_a, da, _ = legs[index - 1]
        meet = cross(middle_a, da, middle_b, db)
        if meet is not None and np.hypot(*(meet - was)) <= corner:
            result.append(meet)
        else:
            result.append(middle_a + da * float(da @ (was - middle_a)))
            result.append(middle_b + db * float(db @ (was - middle_b)))
    return np.array(result)
