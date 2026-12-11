"""Our single-stroke font, read from the file the web app draws with.

web/src/views/fonts/silkscreen.json is the one copy (its "about" describes
the format); web/src/views/stroke-font.ts lays text out from it the same
way, so a label fitted here is drawn there exactly as it was fitted.
"""

import json
import math
from functools import cache
from pathlib import Path
from typing import Any

FONT_FILE = Path(__file__).resolve().parents[2] / "web" / "src" / "views" / "fonts" / "silkscreen.json"

Point = tuple[float, float]


@cache
def font() -> dict[str, Any]:
    return json.loads(FONT_FILE.read_text(encoding="utf-8"))


def can_draw(character: str) -> bool:
    return character in font()["glyphs"]


def _arc(cx: float, cy: float, rx: float, ry: float, start: float, end: float, step: float) -> list[Point]:
    count = max(2, math.ceil(abs(end - start) / step) + 1)
    points = []
    for index in range(count):
        angle = math.radians(start + (end - start) * index / (count - 1))
        points.append((cx + rx * math.cos(angle), cy + ry * math.sin(angle)))
    return points


def glyph(character: str) -> list[list[Point]]:
    """A character's strokes as polylines, in its cell's units (capital
    height 1); none for a character the font has no glyph for, a gap."""
    data = font()
    strokes = []
    for stroke in data["glyphs"].get(character, []):
        points: list[Point] = []
        for item in stroke:
            if isinstance(item, dict):
                points.extend(_arc(*item["arc"], data["arcStep"]))
            else:
                points.append((float(item[0]), float(item[1])))
        strokes.append(points)
    return strokes


def text_width(text: str, advance: float) -> float:
    """How wide `text` is, in capital heights, from its first glyph's left edge to its last's right."""
    return 0.0 if not text else (len(text) - 1) * advance + font()["width"]


def text_lines(text: str, at: Point, size: float, angle: float, advance: float | None = None) -> list[list[Point]]:
    """`text`'s strokes as polylines, centred on `at`, capitals `size` tall,
    turned `angle` degrees clockwise about `at`; `advance` is the cell's
    width in capital heights, the font's own by default."""
    step = font()["advance"] if advance is None else advance
    left = -text_width(text, step) / 2
    turn = math.radians(angle)
    cos, sin = math.cos(turn), math.sin(turn)
    lines = []
    for index, character in enumerate(text):
        for stroke in glyph(character):
            line = []
            for x, y in stroke:
                u, v = (left + index * step + x) * size, (y - 0.5) * size
                line.append((at[0] + u * cos - v * sin, at[1] + u * sin + v * cos))
            lines.append(line)
    return lines
