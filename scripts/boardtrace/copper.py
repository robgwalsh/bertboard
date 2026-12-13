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


def broad(copper: np.ndarray, t: dict[str, Any]) -> np.ndarray:
    """The copper that is broad, not a track. Its core is what is left of
    the copper after an opening as wide as pour_width; the broad copper is
    the copper round that core, out to the copper's own edge, so its
    outline is the photograph's and not the opening's rounded one."""
    disc = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (t["pour_width"], t["pour_width"]))
    core = cv2.morphologyEx(copper.astype(np.uint8), cv2.MORPH_OPEN, disc).astype(bool)
    core = remove_small_objects(core, max_size=t["min_pour"])
    reach = t["pour_width"] // 2 + 2
    near = cv2.dilate(core.astype(np.uint8), np.ones((reach, reach), np.uint8)).astype(bool)
    return copper & near


def founded(copper: np.ndarray, seen: np.ndarray, hidden: np.ndarray, t: dict[str, Any]) -> np.ndarray:
    """Carried copper less the broad copper nothing broad was seen of: where
    tracks run up to a part or a patch of printing from several sides, what
    is carried under it joins them into a broad shape the board does not
    have. Broad copper under a part is kept where it is one piece with
    broad copper that shows."""
    wide = broad(copper, t)
    count, labels = cv2.connectedComponents(wide.astype(np.uint8), connectivity=8)
    shown = np.zeros(count, bool)
    shown[np.unique(labels[broad(seen, t)])] = True
    shown[0] = True
    return copper & ~(~shown[labels] & hidden)


def split(copper: np.ndarray, t: dict[str, Any]) -> tuple[np.ndarray, np.ndarray]:
    """The copper as its broad pours and its narrow tracks."""
    pour = broad(copper, t)
    # Teeth and nicks narrower than pour_smooth are the photograph's grain, not the board's.
    grain = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (t["pour_smooth"], t["pour_smooth"]))
    pour = cv2.morphologyEx(pour.astype(np.uint8), cv2.MORPH_OPEN, grain)
    pour = cv2.morphologyEx(pour, cv2.MORPH_CLOSE, grain).astype(bool)
    margin = cv2.dilate(pour.astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool)
    return pour, copper & ~margin


def rounded(mask: np.ndarray, size: int) -> np.ndarray:
    """A mask with its corners and its edge's grain rounded over `size`
    pixels: what is set in most of the pixels round each one."""
    soft = 2 * (size // 2) + 1
    return cv2.GaussianBlur(mask.astype(np.uint8) * 255, (soft, soft), 0) > 127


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


def widths(lines: list[np.ndarray], tracks: np.ndarray, reach: float, default: float) -> list[float]:
    """How wide each line's track is, in pixels: the median, along the line,
    of twice the distance from the track's middle to its edge. A line is a
    simplified centreline, so the middle is looked for within `reach`
    pixels of it; where the line crosses no copper (it was carried across
    printing) there is nothing to measure, and a line that is nowhere on
    copper is `default` wide."""
    depth = cv2.distanceTransform(tracks.astype(np.uint8), cv2.DIST_L2, 5)
    size = 2 * int(np.ceil(reach)) + 1
    middle = cv2.dilate(depth, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (size, size)))
    height, width = tracks.shape
    found = []
    for line in lines:
        samples = []
        for a, b in zip(line[:-1], line[1:]):
            count = max(int(np.hypot(*(b - a))), 1)
            xs = np.clip(np.round(np.linspace(a[0], b[0], count)).astype(int), 0, width - 1)
            ys = np.clip(np.round(np.linspace(a[1], b[1], count)).astype(int), 0, height - 1)
            samples.append(middle[ys, xs])
        halves = np.concatenate(samples) if samples else np.zeros(0)
        halves = halves[halves >= 1]
        found.append(round(2 * float(np.median(halves)), 1) if halves.size else default)
    return found


def _sighted(value: np.ndarray, seen: np.ndarray, shift: int) -> tuple[np.ndarray, np.ndarray]:
    """For every pixel, the value at the nearest seen pixel above it, going
    up and `shift` pixels across with each row, and how many rows up that
    is (a seen pixel sights itself, none up; no seen pixel, infinitely far)."""
    found = value.copy()
    far = np.where(seen, 0.0, np.inf).astype(np.float32)
    for row in range(1, len(value)):
        above, above_far = np.roll(found[row - 1], shift), np.roll(far[row - 1], shift) + 1
        if shift:
            edge = 0 if shift > 0 else -1
            above_far[edge] = np.inf
        found[row] = np.where(seen[row], value[row], above)
        far[row] = np.where(seen[row], 0, above_far)
    return found, far


def _sightings(value: np.ndarray, seen: np.ndarray) -> list[tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]]:
    """Along each of the four lines through every pixel (level, upright and
    the two diagonals): the value and distance of the nearest seen pixel one
    way, then the other. Distances are in pixels."""
    axes = []
    for shift, step in ((0, 1.0), (1, np.sqrt(2)), (-1, np.sqrt(2))):
        up, up_far = _sighted(value, seen, shift)
        down, down_far = _sighted(value[::-1], seen[::-1], -shift)
        axes.append((up, up_far * step, down[::-1], down_far[::-1] * step))
    left, left_far = _sighted(value.T, seen.T, 0)
    right, right_far = _sighted(value.T[::-1], seen.T[::-1], 0)
    axes.append((left.T, left_far.T, right[::-1].T, right_far[::-1].T))
    return axes


def carried(copper: np.ndarray, hidden: np.ndarray, board: np.ndarray, reach: float, bordered: float = 0.5) -> np.ndarray:
    """The copper carried on under what hides the board. Copper under a
    part, a blob of solder or a stroke of ink cannot be seen, and taking it
    for bare board bites the shape of each one out of the copper it lies on.

    A board's edges run straight, level, upright or at 45 degrees, so each
    hidden pixel looks both ways along those four lines to the board seen
    nearest: where both ends of a line are seen within `reach` pixels and
    agree, copper or bare, the line votes for that, the more the shorter it
    is; an edge that runs under a part so comes out the other side
    straight. Where no line agrees, the pixel takes the side that most of
    the board seen nearest it is on (a blur of the seen copper over a blur
    of the seen board, from fine to coarse), up to `reach` pixels in;
    further in nothing is known, and it is left bare. The edge all this
    makes is then smoothed where it is hidden, and a patch of carried copper
    with less than `bordered` of the board seen beside it copper is left
    out (`_unfounded`)."""
    seen = board & ~hidden
    under = hidden & board
    known = copper & seen
    votes = np.zeros(copper.shape, np.float32)
    for one, one_far, other, other_far in _sightings(known, seen):
        agree = (one == other) & (one_far <= reach) & (other_far <= reach)
        weight = np.where(agree, 1 / np.maximum(one_far + other_far, 1), 0)
        votes += np.where(one, weight, -weight)
    result = known | (under & (votes > 0))
    todo = under & (votes == 0)
    weight = seen.astype(np.float32)
    value = known.astype(np.float32)
    sigma = 1.0
    while todo.any() and sigma <= reach / 1.28:
        share = cv2.GaussianBlur(weight, (0, 0), sigma)
        # A tenth of the blur on seen board: within 1.28 sigma of its edge.
        near = todo & (share > 0.1)
        result = result | (near & (cv2.GaussianBlur(value, (0, 0), sigma) > share / 2))
        todo = todo & ~near
        sigma *= 2
    for _ in range(3):
        smooth = cv2.GaussianBlur(result.astype(np.float32), (0, 0), 2) > 0.5
        result = np.where(under, smooth, result)
    return result & ~_unfounded(result & under, seen, known, bordered)


def _unfounded(patches: np.ndarray, seen: np.ndarray, known: np.ndarray, bordered: float) -> np.ndarray:
    """The patches of carried copper that the copper seen does not bear out:
    those with less than `bordered` of the board seen right beside them
    copper. Copper carried under a part that lies on a pour has the pour
    round it; a patch made up under a part that thin tracks run up to has
    mostly bare board round it, and no shape the photograph gave it."""
    count, labels = cv2.connectedComponents(patches.astype(np.uint8), connectivity=8)
    if count < 2:
        return np.zeros_like(patches)
    beside = cv2.dilate(labels.astype(np.float32), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7))).astype(int)
    board = np.bincount(beside[seen], minlength=count)
    copper = np.bincount(beside[known], minlength=count)
    drop = copper < bordered * board
    drop[0] = False
    return drop[labels]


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
