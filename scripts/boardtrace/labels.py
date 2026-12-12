"""Fitting a board's confirmed labels to its printing.

A label in the config is a fact about the photograph: its text, the box it
is printed in and which way it reads. The tracer finds where our font's
rendering of the text lies best over the ink: its middle, capital height,
letter spacing and a fine turn, starting from the box. Two distances are
weighed (chamfer matching): from the rendering's strokes to the nearest ink,
so no stroke is drawn where nothing is printed, and from the ink under the
rendering to its nearest stroke, so no printed stroke is left undrawn;
both measured to the ink's centrelines, where a font's strokes lie. The
ink's own stroke width is measured under the fitted strokes, so big
lettering is drawn as heavy as it is printed.
"""

import math
from typing import Any

import cv2
import numpy as np
from skimage.morphology import skeletonize

from . import font

Point = tuple[float, float]

# How far a distance counts, in capital heights: beyond it, a stroke is simply missing.
CAP = 0.35
# How far a label may move from its box's middle, in capital heights, and
# how much smaller or larger than the box says its capitals may be.
DRIFT = 0.6
SIZES = (0.7, 1.4)
# The finest steps the search takes: pixels, shares of the size, degrees.
FINEST = {"x": 0.25, "y": 0.25, "size": 0.005, "pitch": 0.005, "turn": 0.25}


def _start(label: dict[str, Any]) -> dict[str, float]:
    """Where the search starts: the box's middle, and the size and letter pitch its sides imply."""
    x, y, width, height = label["box"]
    across = label["angle"] in (0, 180)
    size = float(height if across else width)
    length = float(width if across else height)
    count = len(label["text"])
    shape = font.font()
    advance = shape["advance"] if count < 2 else (length / size - shape["width"]) / (count - 1)
    advance = min(max(advance, 0.75 * shape["advance"]), 1.25 * shape["advance"])
    return {"x": x + width / 2, "y": y + height / 2, "size": size, "pitch": advance * size, "turn": 0.0}


def _lines(text: str, p: dict[str, float], angle: float) -> list[list[Point]]:
    """The text's strokes for a guess: its letters `pitch` pixels apart,
    whatever their size, so the size and the spacing are searched apart."""
    return font.text_lines(text, (p["x"], p["y"]), p["size"], angle + p["turn"], p["pitch"] / p["size"])


def _samples(lines: list[list[Point]], spacing: float = 1.0) -> np.ndarray:
    """Points along the lines, about `spacing` pixels apart, ends and dots included."""
    points = []
    for line in lines:
        for a, b in zip(line, line[1:]):
            steps = max(1, int(math.hypot(b[0] - a[0], b[1] - a[1]) / spacing))
            for i in range(steps):
                points.append((a[0] + (b[0] - a[0]) * i / steps, a[1] + (b[1] - a[1]) * i / steps))
        points.append(line[-1])
    return np.array(points, np.float32)


class Window:
    """The ink round one label, and its distances, cut out so each guess is cheap."""

    def __init__(self, ink_mask: np.ndarray, label: dict[str, Any], start: dict[str, float]):
        x, y, width, height = label["box"]
        margin = int(start["size"])
        self.left, self.top = max(x - margin, 0), max(y - margin, 0)
        right = min(x + width + margin, ink_mask.shape[1])
        bottom = min(y + height + margin, ink_mask.shape[0])
        filled = ink_mask[self.top : bottom, self.left : right].astype(np.uint8)
        # The strokes' centrelines, which a font's strokes are compared with:
        # anywhere inside a broad stroke is as near as its middle to the
        # filled ink, which would let a wrong size fit as well as the right one.
        self.ink = skeletonize(filled.astype(bool)).astype(np.uint8)
        # Each pixel's distance to the nearest centreline, and the ink's depth.
        self.to_ink = cv2.distanceTransform(1 - self.ink, cv2.DIST_L2, 5)
        # The deepest the ink is near each pixel: a stroke's half width, near its middle.
        self.depth = cv2.dilate(cv2.distanceTransform(filled, cv2.DIST_L2, 5), np.ones((3, 3), np.uint8))
        # The reviewed box: all the ink in it is the label's.
        self.boxed = np.zeros(self.ink.shape, bool)
        self.boxed[y - self.top : y - self.top + height, x - self.left : x - self.left + width] = True

    def local(self, points: np.ndarray) -> np.ndarray:
        return points - np.array([self.left, self.top], np.float32)

    def cost(self, lines: list[list[Point]], size: float) -> float:
        """How badly the lines lie over the ink: both ways' mean distance, each capped, in capital heights."""
        cap = CAP * size
        height, width = self.ink.shape
        model = self.local(_samples(lines))
        inside = (model[:, 0] >= 0) & (model[:, 0] < width) & (model[:, 1] >= 0) & (model[:, 1] < height)
        to_ink = np.full(len(model), cap, np.float32)
        cells = model[inside].astype(int)
        to_ink[inside] = np.minimum(self.to_ink[cells[:, 1], cells[:, 0]], cap)
        # The ink this text should account for: what lies within its own
        # outline, and all of its box's, or letters set closer than the
        # ink's would answer for less of it and fit the better for that.
        drawn = np.zeros(self.ink.shape, np.uint8)
        for line in lines:
            points = np.round(self.local(np.array(line, np.float32)) * 4).astype(np.int32).reshape(-1, 1, 2)
            cv2.polylines(drawn, [points], False, 1, 1, cv2.LINE_8, shift=2)
        reach = cv2.dilate(drawn, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * int(cap) + 1,) * 2))
        to_model = cv2.distanceTransform(1 - drawn, cv2.DIST_L2, 5)
        near = self.ink.astype(bool) & (reach.astype(bool) | self.boxed)
        missed = float(np.minimum(to_model[near], cap).mean()) if near.any() else cap
        return (float(to_ink.mean()) + missed) / size

    def width(self, lines: list[list[Point]]) -> float:
        """The ink's stroke width under the lines, in pixels: twice the median depth where they lie on ink."""
        model = self.local(_samples(lines)).astype(int)
        height, width = self.ink.shape
        keep = (model[:, 0] >= 0) & (model[:, 0] < width) & (model[:, 1] >= 0) & (model[:, 1] < height)
        depths = self.depth[model[keep, 1], model[keep, 0]]
        depths = depths[depths > 0]
        return round(2 * float(np.median(depths)), 1) if depths.size else 0.0


def fit(label: dict[str, Any], ink_mask: np.ndarray) -> dict[str, Any]:
    """A label fitted to the ink: where its middle is, how tall its capitals
    are, its spacing, its turn and stroke width, and how well it fits (the
    mean distance, in capital heights, between its strokes and the ink)."""
    text, angle = label["text"], label["angle"]
    p = _start(label)
    window = Window(ink_mask, label, p)
    origin = p

    def cost(q: dict[str, float]) -> float:
        # The label stays where its box says, give or take: the search may
        # not wander off onto other printing.
        reach = DRIFT * origin["size"]
        if abs(q["x"] - origin["x"]) > reach or abs(q["y"] - origin["y"]) > reach:
            return math.inf
        if not SIZES[0] <= q["size"] / origin["size"] <= SIZES[1] or abs(q["turn"]) > 4:
            return math.inf
        return window.cost(_lines(text, q, angle), q["size"])

    best = cost(p)
    # The box can be off by half a capital either way, and take in a stray
    # mark that misleads the spacing it implies: try a coarse grid first.
    size = p["size"]
    start = p
    for pitch in np.linspace(0.84, 1.16, 5) * font.font()["advance"] * size:
        for dx in np.linspace(-0.5, 0.5, 5) * size:
            for dy in np.linspace(-0.5, 0.5, 5) * size:
                q = start | {"x": start["x"] + dx, "y": start["y"] + dy, "pitch": float(pitch)}
                c = cost(q)
                if c < best:
                    p, best = q, c
    steps = {"x": 0.1 * size, "y": 0.1 * size, "size": 0.05 * size, "pitch": 0.04 * size, "turn": 1.5}
    while any(steps[key] > FINEST[key] * (size if key in ("size", "pitch") else 1) for key in steps):
        improved = False
        for key in steps:
            for sign in (-1, 1):
                q = p | {key: p[key] + sign * steps[key]}
                c = cost(q)
                if c < best:
                    p, best, improved = q, c, True
        if not improved:
            steps = {key: step / 2 for key, step in steps.items()}
    lines = _lines(text, p, angle)
    result: dict[str, Any] = {
        "text": text,
        "at": [round(float(p["x"]), 1), round(float(p["y"]), 1)],
        "size": round(float(p["size"]), 2),
        "angle": round(float(angle + p["turn"]), 2),
        "advance": round(float(p["pitch"] / p["size"]), 3),
        "width": window.width(lines),
        "fit": round(float(best), 3),
    }
    return result


def mask_of(fitted: list[dict[str, Any]], shape: tuple[int, ...], margin: float) -> np.ndarray:
    """Where the fitted labels' strokes are, widened by `margin` pixels each
    side of their ink: the printing that is text, not graphics."""
    mask = np.zeros(shape[:2], np.uint8)
    for label in fitted:
        thickness = max(1, int(round(label["width"] + 2 * margin)))
        lines = font.text_lines(label["text"], tuple(label["at"]), label["size"], label["angle"], label["advance"])
        for line in lines:
            points = np.round(np.array(line) * 4).astype(np.int32).reshape(-1, 1, 2)
            cv2.polylines(mask, [points], False, 1, thickness, cv2.LINE_8, shift=2)
    return mask.astype(bool)


def inside_any(points: np.ndarray, fitted: list[dict[str, Any]], margin: float) -> bool:
    """Whether every point lies inside one label's box, grown by `margin` capital heights each way."""
    for label in fitted:
        size = label["size"]
        half_length = (font.text_width(label["text"], label["advance"]) / 2 + margin) * size
        half_height = (0.5 + margin) * size
        turn = math.radians(label["angle"])
        offsets = points - np.array(label["at"])
        along = offsets[:, 0] * math.cos(turn) + offsets[:, 1] * math.sin(turn)
        across = -offsets[:, 0] * math.sin(turn) + offsets[:, 1] * math.cos(turn)
        if bool(((np.abs(along) <= half_length) & (np.abs(across) <= half_height)).all()):
            return True
    return False
