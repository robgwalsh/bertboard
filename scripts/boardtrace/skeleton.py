"""Thinning a mask to its centrelines and walking them into polylines."""

from collections.abc import Iterator

import cv2
import numpy as np
from skimage.morphology import skeletonize

NEIGHBOURS = [(-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1)]

Pixel = tuple[int, int]


def walk(skeleton: np.ndarray, whole: bool = False) -> Iterator[list[Pixel]]:
    """The skeleton's pieces between ends and junctions, as (x, y) pixels;
    with whole, also its closed loops, which have neither (a loop's first
    pixel is repeated at its end), and its lone pixels, which are dots."""
    height, width = skeleton.shape

    def around(y: int, x: int) -> Iterator[Pixel]:
        for dy, dx in NEIGHBOURS:
            v, u = y + dy, x + dx
            if 0 <= v < height and 0 <= u < width and skeleton[v, u]:
                yield v, u

    ys, xs = np.nonzero(skeleton)
    nodes = {(y, x) for y, x in zip(ys, xs) if sum(1 for _ in around(y, x)) != 2}
    walked: set[tuple[Pixel, Pixel]] = set()

    def step(a: Pixel, b: Pixel) -> None:
        walked.add((a, b))
        walked.add((b, a))

    for start in nodes:
        for first in around(*start):
            if (start, first) in walked:
                continue
            step(start, first)
            path, previous, current = [start, first], start, first
            while current not in nodes:
                following = next(
                    (n for n in around(*current) if n != previous and (current, n) not in walked),
                    None,
                )
                if following is None:
                    break
                step(current, following)
                previous, current = current, following
                path.append(current)
            yield [(x, y) for y, x in path]
    if not whole:
        return
    for start in nodes:
        if not any(True for _ in around(*start)):
            yield [(start[1], start[0])]
    seen = {pixel for pair in walked for pixel in pair} | nodes
    for start in zip(ys, xs):
        if start in seen:
            continue
        path, previous, current = [start], None, start
        while True:
            seen.add(current)
            following = next((n for n in around(*current) if n != previous and n not in seen), None)
            if following is None:
                break
            previous, current = current, following
            path.append(current)
        yield [(x, y) for y, x in [*path, start]]


def track_width(mask: np.ndarray) -> float:
    """How wide a mask's strokes are, in pixels: the median of twice the
    distance from each point of their centrelines to their edge."""
    distance = cv2.distanceTransform(mask.astype(np.uint8), cv2.DIST_L2, 5)
    widths = 2 * distance[skeletonize(mask.astype(bool))]
    widths = widths[widths >= 2]
    return round(float(np.median(widths)), 1) if widths.size else 0.0
