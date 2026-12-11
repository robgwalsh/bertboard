"""Reading a printed word with OCR, to propose its text.

Only scripts/label-board.sh's proposals use this: the trace never runs OCR,
so a board traces the same from its committed labels whatever the reader
would say. RapidOCR (Apache-2.0) runs PaddleOCR's recognition model
(Apache-2.0), shipped in its wheel, on the CPU with ONNX Runtime.
"""

from functools import cache

import cv2
import numpy as np

# How tall the capitals are scaled to for the reader, which reads lines 48 pixels high.
READ_HEIGHT = 30
# Which way to turn a crop to make a word that reads turned this far clockwise upright.
UPRIGHT = {0: None, 90: cv2.ROTATE_90_COUNTERCLOCKWISE, 180: cv2.ROTATE_180, 270: cv2.ROTATE_90_CLOCKWISE}


@cache
def _engine():  # type: ignore[no-untyped-def]
    from rapidocr_onnxruntime import RapidOCR

    return RapidOCR()


def upright(crop: np.ndarray, angle: int) -> np.ndarray:
    """A crop of a word that reads turned `angle` degrees clockwise, turned to read across."""
    turn = UPRIGHT[angle]
    return crop if turn is None else cv2.rotate(crop, turn)


def read(crop: np.ndarray, size: float) -> tuple[str, float]:
    """The text in an upright crop of one line whose capitals are `size`
    pixels tall, and how sure the reader is of it (0 to 1)."""
    scale = READ_HEIGHT / max(size, 1.0)
    image = cv2.resize(crop, None, fx=scale, fy=scale, interpolation=cv2.INTER_CUBIC)
    image = cv2.copyMakeBorder(image, 8, 8, 8, 8, cv2.BORDER_REPLICATE)
    result, _ = _engine()(image, use_det=False, use_cls=False, use_rec=True)
    if not result:
        return "", 0.0
    text, confidence = result[0]
    return str(text).strip(), float(confidence)
