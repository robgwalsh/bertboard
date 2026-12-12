"""Reading a board's photograph as every tool sees it.

A photograph is set square first, where its config says how, on a canvas
grown to hold all of it, so every point and box in the config, and in what
is traced from it, is in the squared photograph's pixels:

    photo.turn    degrees clockwise, for a board lying a little off square
    photo.square  for a board photographed from one side: the four corners,
                  clockwise from the top left, in the photograph as it was
                  taken, of anything on the board that is a rectangle, which
                  is drawn as one, as wide as it is in the photograph;
                  photo.aspect is its width over its height where that is
                  known, else it is as high as the photograph shows it
"""

from pathlib import Path
from typing import Any

import cv2
import numpy as np

# The squared photograph may be this many times the photograph's size, each
# way; a `square` that asks for more is four corners in the wrong order.
MAX_GROWTH = 3


def _background(image: np.ndarray) -> tuple[int, ...]:
    """The colour of the image's corners: the background a board is photographed on."""
    corners = np.array([image[0, 0], image[0, -1], image[-1, 0], image[-1, -1]])
    return tuple(int(channel) for channel in np.median(corners, axis=0))


def _warped(image: np.ndarray, matrix: np.ndarray) -> np.ndarray:
    """The image through `matrix` (3 by 3), moved so that all of it is on the canvas."""
    height, width = image.shape[:2]
    corners = np.array([[0, 0, 1], [width, 0, 1], [width, height, 1], [0, height, 1]], np.float64)
    through = corners @ matrix.T
    # A corner whose depth changes sign lies past the horizon the matrix sets.
    depths = through[:, 2] / matrix[2, 2]
    # Rounded, so that a quarter turn's canvas is not a pixel bigger for the arithmetic's dust.
    ends = (through[:, :2] / through[:, 2:]).round(6)
    left, top = np.floor(ends.min(0))
    new_width, new_height = (np.ceil(ends.max(0)) - (left, top)).astype(int)
    if depths.min() <= 0 or new_width > MAX_GROWTH * width or new_height > MAX_GROWTH * height:
        raise ValueError("the photograph does not stay in bounds when squared: check photo.square's corners and their order")
    shift = np.array([[1, 0, -left], [0, 1, -top], [0, 0, 1]], np.float64)
    return cv2.warpPerspective(image, shift @ matrix, (int(new_width), int(new_height)), flags=cv2.INTER_CUBIC,
                               borderValue=_background(image))


def turned(image: np.ndarray, degrees: float) -> np.ndarray:
    """The image turned `degrees` clockwise about its middle."""
    if degrees == 0:
        return image
    height, width = image.shape[:2]
    # OpenCV's angle is anticlockwise.
    matrix = np.vstack([cv2.getRotationMatrix2D((width / 2, height / 2), -degrees, 1.0), [0, 0, 1]])
    return _warped(image, matrix)


def squared(image: np.ndarray, corners: list[list[float]], aspect: float | None = None) -> np.ndarray:
    """The image as if photographed square-on: the four `corners` (clockwise
    from the top left) become a rectangle as wide as the mean of its top and
    bottom, and `aspect` times narrower in height (by default, as high as
    the mean of its sides)."""
    quad = np.array(corners, np.float32)
    side = lambda a, b: float(np.hypot(*(quad[a] - quad[b])))
    width = (side(0, 1) + side(3, 2)) / 2
    height = width / aspect if aspect else (side(0, 3) + side(1, 2)) / 2
    rectangle = quad[0] + np.array([[0, 0], [width, 0], [width, height], [0, height]], np.float32)
    return _warped(image, cv2.getPerspectiveTransform(quad, rectangle).astype(np.float64))


def photograph(config: dict[str, Any], path: Path | str) -> np.ndarray | None:
    """The photograph at `path` (BGR), set square as its config says; None if it cannot be read."""
    image = cv2.imread(str(path))
    if image is None:
        return None
    photo = config["photo"]
    if "square" in photo:
        return squared(image, photo["square"], photo.get("aspect"))
    return turned(image, photo.get("turn", 0))
