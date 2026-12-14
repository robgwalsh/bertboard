"""Tracing a chip's metal from its reconstructed mask: an image in flat
colours, one for the power rails, one for ground and one for signals.

Unlike a photograph, a mask needs no judgement: each pixel is one of its
colours or empty, so the outlines are exact, right-angled where the mask is.
"""

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import cv2
import numpy as np

# The kinds of metal, in the order their numbers stand for in a `kinds` image.
KINDS = ("power", "ground", "signal")
# Each kind's colour in a mask: red, green and blue, as OpenCV orders them.
_COLOURS = {"power": (0, 0, 255), "ground": (0, 255, 0), "signal": (255, 0, 0)}

# How much of a mask the outlines must cover: they are exact but for slanted edges, drawn straight.
LEAST_OVERLAP = 0.999

Ring = list[tuple[int, int]]


@dataclass(frozen=True)
class Die:
    """A die's metal: `kinds` holds 0 where a pixel has none, else 1 + its kind's place in KINDS."""

    kinds: np.ndarray

    @property
    def size(self) -> tuple[int, int]:
        height, width = self.kinds.shape
        return width, height


def classified(image: np.ndarray) -> np.ndarray:
    """A mask's pixels as kinds of metal: those at least half opaque and of
    just one of the three colours. A mask's black surround is none of them."""
    if image.ndim != 3 or image.shape[2] != 4:
        raise ValueError("a mask must be an image with transparency")
    solid = image[..., 3] >= 128
    colours = image[..., :3]
    kinds = np.zeros(image.shape[:2], np.uint8)
    for number, name in enumerate(KINDS, start=1):
        channel = _COLOURS[name].index(255)
        others = [c for c in range(3) if c != channel]
        own = colours[..., channel] >= 128
        kinds[solid & own & (colours[..., others] < 128).all(axis=2)] = number
    return kinds


def _filled_in(kinds: np.ndarray, corner: np.ndarray, places: dict[str, Any]) -> np.ndarray:
    """`kinds` with `corner`, another mask's, scaled and moved onto its empty pixels inside the polygon `within`."""
    height, width = kinds.shape
    matrix = np.array([[places["scale"][0], 0, places["at"][0]], [0, places["scale"][1], places["at"][1]]], float)
    moved = cv2.warpAffine(corner, matrix, (width, height), flags=cv2.INTER_NEAREST)
    within = np.zeros_like(kinds)
    cv2.fillPoly(within, [np.array(places["within"], np.int32)], 1)
    result = kinds.copy()
    empty = (within > 0) & (kinds == 0)
    result[empty] = moved[empty]
    return result


def load(config: dict[str, Any], sources: Path) -> Die:
    """The die `config` describes, from the masks fetched into `sources`, each under its SHA-256."""

    def read(mask: dict[str, Any]) -> np.ndarray:
        path = sources / f"{mask['sha256']}.png"
        image = cv2.imread(str(path), cv2.IMREAD_UNCHANGED)
        if image is None:
            raise ValueError(f"{path} is not an image")
        return classified(image)

    kinds = read(config["mask"])
    for places in config.get("corners", []):
        kinds = _filled_in(kinds, read(places["mask"]), places)
    return Die(kinds)


def _runs(edge: np.ndarray) -> np.ndarray:
    """The runs of one sign along each row of `edge`: rows of (row, start, end, sign), the end just past the run."""
    padded = np.pad(edge, ((0, 0), (1, 1)))
    row, at = np.nonzero(padded[:, 1:] != padded[:, :-1])
    # Each change ends the run before it and starts the one after.
    sign = padded[row, at + 1]
    next_same = np.append(row[1:] == row[:-1], False)
    starts = np.nonzero(sign != 0)[0]
    if not next_same[starts].all():
        raise AssertionError("a run has no end")
    return np.stack([row[starts], at[starts], at[starts + 1], sign[starts]], axis=1)


def rings(metal: np.ndarray) -> list[Ring]:
    """The outlines of `metal`'s pieces and of the holes in them, along the
    pixels' edges, each a ring of corners that alternate across and down:
    what fills them by the even-odd rule is the metal, exactly."""
    solid = np.pad(metal.astype(np.int8), 1)
    across = _runs(np.diff(solid, axis=0))
    down = _runs(np.diff(solid, axis=1).T)
    # Rightwards along a top edge, leftwards along a bottom one; up a left edge, down a right one.
    level = {}
    for y, x0, x1, sign in across.tolist():
        start, end = ((x0, y + 1), (x1, y + 1)) if sign > 0 else ((x1, y + 1), (x0, y + 1))
        level.setdefault(start, []).append(end)
    upright = {}
    for x, y0, y1, sign in down.tolist():
        start, end = ((x + 1, y1), (x + 1, y0)) if sign > 0 else ((x + 1, y0), (x + 1, y1))
        upright.setdefault(start, []).append(end)
    found: list[Ring] = []
    while level:
        first = next(iter(level))
        ring: Ring = []
        at = first
        while True:
            for edges in (level, upright):
                ring.append((at[0] - 1, at[1] - 1))
                ends = edges[at]
                following = ends.pop()
                if not ends:
                    del edges[at]
                at = following
            if at == first:
                break
        found.append(ring)
    return found


def smoothed(ring: Ring, tolerance: float) -> Ring:
    """`ring` without the staircases a slanted or rounded edge makes in
    pixels: runs of steps shorter than `tolerance` pixels become the line
    through them; longer legs are kept as they are."""
    count = len(ring)
    legs = [abs(ring[(i + 1) % count][0] - ring[i][0]) + abs(ring[(i + 1) % count][1] - ring[i][1]) for i in range(count)]
    # A corner between two long legs is the mask's; one in a staircase is the pixels'.
    kept = [i for i in range(count) if legs[i] >= tolerance or legs[i - 1] >= tolerance]
    if len(kept) < 3:
        points = cv2.approxPolyDP(np.array(ring, np.int32).reshape(-1, 1, 2), tolerance / 2, True).reshape(-1, 2)
        return [(int(x), int(y)) for x, y in points]
    result: Ring = []
    for place, i in enumerate(kept):
        following = kept[(place + 1) % len(kept)]
        result.append(ring[i])
        gap = (following - i) % count
        if gap > 1:
            stairs = [ring[(i + k) % count] for k in range(gap + 1)]
            line = cv2.approxPolyDP(np.array(stairs, np.int32).reshape(-1, 1, 2), tolerance / 2, False).reshape(-1, 2)
            result += [(int(x), int(y)) for x, y in line[1:-1]]
    return result


def path(outlines: list[Ring]) -> str:
    """The rings as one SVG path, each leg by how far it goes, which packs small."""
    parts = []
    for ring in outlines:
        x, y = ring[0]
        legs = [f"M{x} {y}"]
        for nx, ny in ring[1:]:
            dx, dy = nx - x, ny - y
            if dx and dy:
                legs.append(f"l{dx} {dy}")
            elif dx:
                legs.append(f"h{dx}")
            elif dy:
                legs.append(f"v{dy}")
            x, y = nx, ny
        parts.append("".join(legs) + "z")
    return "".join(parts)


def drawn(outlines: list[Ring], size: tuple[int, int]) -> np.ndarray:
    """The rings filled by the even-odd rule, as a browser fills them: a
    pixel is metal if its middle is. (OpenCV's fill paints the outline too.)"""
    width, height = size
    crossings = np.zeros((height, width + 1), np.int32)
    for ring in outlines:
        for (x0, y0), (x1, y1) in zip(ring, ring[1:] + ring[:1], strict=True):
            if y0 == y1:
                continue
            rows = np.arange(min(y0, y1), max(y0, y1))
            at = x0 + (rows + 0.5 - y0) * (x1 - x0) / (y1 - y0)
            np.add.at(crossings, (rows, np.ceil(at - 0.5).astype(int)), 1)
    return np.cumsum(crossings, axis=1)[:, :width] % 2 == 1


@dataclass(frozen=True)
class Traced:
    """A die as the app draws it: its size in the mask's pixels, each kind
    of metal as a path, the signal metal each bond pad is one piece with
    (none for a pad on a supply rail), and how well each kind covers the
    mask (intersection over union)."""

    size: tuple[int, int]
    metal: dict[str, str]
    pads: list[str]
    overlap: dict[str, float]


def traced(die: Die, tolerance: float, places: list[list[int]]) -> Traced:
    def outlined(shape: np.ndarray) -> list[Ring]:
        return [ring for ring in (smoothed(ring, tolerance) for ring in rings(shape)) if len(ring) >= 3]

    signal = 1 + KINDS.index("signal")
    _, pieces = cv2.connectedComponents((die.kinds == signal).astype(np.uint8), connectivity=4)
    pads = []
    for x, y in places:
        if die.kinds[y, x] == 0:
            raise ValueError(f"the pad at {x}, {y} is not on metal")
        pads.append(path(outlined(pieces == pieces[y, x])) if pieces[y, x] else "")
    metal, overlap = {}, {}
    for number, name in enumerate(KINDS, start=1):
        shape = die.kinds == number
        outlines = outlined(shape)
        filled = drawn(outlines, die.size)
        union = np.count_nonzero(filled | shape)
        overlap[name] = float(np.count_nonzero(filled & shape) / union) if union else 1.0
        metal[name] = path(outlines)
    return Traced(die.size, metal, pads, overlap)


def module(config: dict[str, Any], result: Traced) -> str:
    """The generated TypeScript module."""
    width, height = result.size
    lines = [
        f"// Generated by scripts/trace-die.sh from scripts/dies/{config['name']}.json and",
        f"// {config['credit']['name']}'s masks ({config['credit']['licence']}), {config['credit']['page']}",
        "// Do not edit: change the config and run the script again.",
        "",
        'import type { TracedDie } from "../../dies/silicon";',
        "",
        "/** The die's metal, in its mask's pixels. */",
        "export const METAL: TracedDie = {",
        f"  width: {width},",
        f"  height: {height},",
        *(f"  {name}: {json.dumps(d)}," for name, d in result.metal.items()),
        "  pads: [",
        *(f"    {json.dumps(d)}," for d in result.pads),
        "  ],",
        "};",
    ]
    return "\n".join(lines) + "\n"


def picture(die: Die) -> np.ndarray:
    """The die's kinds of metal in colour, to look at."""
    palette = np.array([(255, 255, 255), *(_COLOURS[name] for name in KINDS)], np.uint8)
    return palette[die.kinds]


def main(arguments: list[str]) -> None:
    """Traces the die of CONFIG, its masks in SOURCES, to the module OUT, and draws it to DEBUG if given."""
    config_path, sources, out, *debug = arguments
    config = json.loads(Path(config_path).read_text(encoding="utf-8"))
    die = load(config, Path(sources))
    result = traced(die, config["tolerance"], config["pads"]["places"])
    for name, overlap in result.overlap.items():
        print(f"trace-die: {name} metal overlaps the mask by {overlap:.4f}")
    poor = [name for name, overlap in result.overlap.items() if overlap < LEAST_OVERLAP]
    if poor:
        raise SystemExit(f"trace-die: {', '.join(poor)} metal is not as the mask has it")
    Path(out).write_text(module(config, result), encoding="utf-8", newline="\n")
    if debug:
        cv2.imwrite(debug[0], picture(die))
