"""A board's paint: the owner's corrections to how the tracer reads its
photograph, made in the app's Board Paint tool or in an image editor.

Colour cannot tell tracks under lettering from a pour, a shadow from bare
board, nor a letter's bowl from a pad; someone looking at the photograph
can, and can paint what is there faster than any rule finds it. The
tracer's reading is written out as a picture the size of the photograph in
three flat colours, bare board, copper and metal (solder pads, plating),
black where nothing is traced:

    python paint-board.py export CONFIG PHOTO OUT

writes OUT/photo.png, OUT/reading.png and OUT/base.png, a copy of the
reading to compare with. Paint on reading.png in its own three colours, the
photograph on a layer under it, then

    python paint-board.py accept CONFIG PHOTO OUT

keeps every pixel that was changed in BOARD.paint.png beside the config:
the same picture, black where the tracer's reading stands. Only the
difference is kept, so a better tracer loses no paint. The paint is the
reading, not the drawing: painted copper is squared, split into pours and
tracks and routed like the rest, and a blob of painted metal is a pad.

    python paint-board.py sheet CONFIG PHOTO OUT

writes contact sheets (sheet-N.png) of every painted place: the
photograph, the tracing without the paint, and with it.
"""

import json
import sys
from pathlib import Path
from typing import Any

import cv2
import numpy as np

from . import config as configs
from . import font
from .photo import photograph

# What a pixel of a reading or of the paint says: nothing (not traced; in
# the paint, as the tracer reads it), bare board, copper, metal. Each one's
# colour (here BGR) is in the one palette the app's Board Paint tool paints
# with, so a reading saved there is in these colours exactly.
NONE, BARE, COPPER, METAL = 0, 1, 2, 3
PALETTE_FILE = Path(__file__).resolve().parents[2] / "web" / "src" / "views" / "paint" / "palette.json"
PALETTE = np.array(
    [colour["rgb"][::-1] for colour in json.loads(PALETTE_FILE.read_text(encoding="utf-8"))["colours"]], np.uint8
)
# The tracing's other colours on a sheet: plating and the printing.
_PLATING, _INK = (150, 150, 140), (255, 255, 255)
# How wide a sheet's picture is at least, in its own pixels (a small box is
# enlarged more, up to 8 times), and how far round a painted place it looks.
_WIDE, _MARGIN = 600, 60
# How many painted places a contact sheet holds.
_ROWS = 6


class PaintError(Exception):
    """Paint that cannot be kept; the message says why."""


def indices(picture: np.ndarray, among: tuple[int, ...] = (NONE, BARE, COPPER, METAL)) -> tuple[np.ndarray, np.ndarray]:
    """What each pixel of a picture says: the one of `among` whose colour
    is nearest, and whether it is that colour exactly."""
    far = np.stack([np.abs(picture.astype(np.int16) - PALETTE[index].astype(np.int16)).sum(axis=2) for index in among])
    nearest = far.argmin(axis=0)
    return np.array(among, np.uint8)[nearest], far.min(axis=0) == 0


def attach(config: dict[str, Any], shape: tuple[int, ...]) -> None:
    """Gives every region of a config its board's kept paint, if there is
    any: the trace reads it as `region["paint"]`."""
    if config.get("paint") is None:
        return
    picture = cv2.imread(config["paint"])
    if picture is None or picture.shape[:2] != tuple(shape[:2]):
        raise PaintError(f"{config['paint']} is not a picture the size of the photograph, {shape[1]} by {shape[0]}")
    kept = indices(picture)[0]
    for region in config["regions"].values():
        region["paint"] = kept


def painted(read: dict[str, Any], kept: np.ndarray, pad_area: float, solder_side: bool) -> dict[str, Any]:
    """A region's reading (`trace.reading`) as its paint has it: painted
    copper is copper and painted bare board is not; a pad painted over is
    gone; a blob of painted metal with no pad in it is a pad at its middle,
    or plating if it is larger than a pad can be (`pad_area`), or a fill
    of solder on a solder side; and painted plating is not board."""
    whole = read["board"] | read["metal"]
    kept = np.where(whole, kept, NONE)
    off = (kept == BARE) | (kept == COPPER)
    pads_found = [(x, y) for x, y in read["pads"] if not off[y, x]]
    metal, filled = read["metal"] & ~off, read["filled"] & ~off
    count, labels, stats, middles = cv2.connectedComponentsWithStats((kept == METAL).astype(np.uint8), connectivity=8)
    for blob in range(1, count):
        here = labels == blob
        if solder_side:
            filled |= here
        elif stats[blob, cv2.CC_STAT_AREA] > pad_area:
            metal |= here
        elif not any(here[y, x] for x, y in pads_found):
            pads_found.append((round(middles[blob][0]), round(middles[blob][1])))
    board = whole & ~metal
    copper = (read["copper"] | (kept == COPPER)) & ~(kept == BARE) & board
    return read | {"board": board, "metal": metal, "filled": filled, "copper": copper, "pads": pads_found}


def reading(lab: np.ndarray, config: dict[str, Any]) -> np.ndarray:
    """The tracer's reading of every traced region, as what each pixel is."""
    from .trace import reading as read_region

    picture = np.zeros(lab.shape[:2], np.uint8)
    for region in config["regions"].values():
        if not region.get("trace", False):
            continue
        read = read_region(lab, region, configs.thresholds(config, region))
        whole = read["board"] | read["metal"]
        picture[read["board"]] = BARE
        picture[read["copper"]] = COPPER
        solder = (read["metal"] | read["filled"]).astype(np.uint8)
        for x, y in read["pads"]:
            cv2.circle(solder, (int(x), int(y)), max(1, round(read["pad_radius"])), 1, -1)
        picture[solder.astype(bool) & whole] = METAL
    return picture


def export(image: np.ndarray, config: dict[str, Any], out: Path) -> list[Path]:
    """Writes the photograph, the reading to paint on and a copy of it to compare with."""
    picture = PALETTE[reading(cv2.cvtColor(image, cv2.COLOR_BGR2LAB), config)]
    out.mkdir(parents=True, exist_ok=True)
    written = []
    for name, each in (("photo.png", image), ("reading.png", picture), ("base.png", picture)):
        cv2.imwrite(str(out / name), each)
        written.append(out / name)
    return written


def accept(out: Path, kept_at: Path) -> tuple[int, int]:
    """Keeps what was painted on OUT/reading.png since it was exported, in
    the picture at `kept_at`, over the paint already there. A painted pixel
    takes the nearest of the three colours. Returns how many pixels were
    kept and how many of them were not one of the colours exactly."""
    edited, base = cv2.imread(str(out / "reading.png")), cv2.imread(str(out / "base.png"))
    if edited is None or base is None:
        raise PaintError(f"{out} has no reading.png and base.png: export first")
    if edited.shape != base.shape:
        raise PaintError(f"reading.png is {edited.shape[1]} by {edited.shape[0]}, not the photograph's {base.shape[1]} by {base.shape[0]}")
    was = indices(base)[0]
    now, exact = indices(edited, (BARE, COPPER, METAL))
    changed = (edited != base).any(axis=2)
    outside = changed & (was == NONE)
    if outside.any():
        ys, xs = np.nonzero(outside)
        raise PaintError(f"{int(outside.sum())} pixels are painted where nothing is traced, round ({int(xs.mean())}, {int(ys.mean())})")
    changed &= now != was
    if not changed.any():
        return 0, 0
    kept = np.zeros(base.shape[:2], np.uint8)
    if kept_at.exists():
        before = cv2.imread(str(kept_at))
        if before is None or before.shape != base.shape:
            raise PaintError(f"{kept_at} is not a picture the size of the photograph")
        kept = indices(before)[0]
    kept[changed] = now[changed]
    cv2.imwrite(str(kept_at), PALETTE[kept])
    return int(changed.sum()), int((changed & ~exact).sum())


def render(traced: dict[str, Any], shape: tuple[int, ...]) -> np.ndarray:
    """A region's tracing as a picture in the photograph's pixels: its copper,
    metal, solder, pads and printing in flat colours."""
    picture = np.zeros((*shape[:2], 3), np.uint8)
    if traced["pour_mask"] is None:
        return picture
    picture[:] = tuple(int(c) for c in PALETTE[BARE])

    def rings(shapes: list[Any]) -> list[np.ndarray]:
        return [np.round(np.array(ring)).astype(np.int32).reshape(-1, 1, 2) for area in shapes for ring in area]

    # Even-odd, as the drawing fills them: a pour's holes are bare.
    for area in traced["pours"]:
        layer = np.zeros(shape[:2], np.uint8)
        for ring in rings([area]):
            hole = np.zeros(shape[:2], np.uint8)
            cv2.fillPoly(hole, [ring], 1)
            layer ^= hole
        picture[layer.astype(bool)] = tuple(int(c) for c in PALETTE[COPPER])
    for line, width in zip(traced["traces"], traced["trace_widths"]):
        cv2.polylines(picture, [np.array(line, np.int32).reshape(-1, 1, 2)], False, tuple(int(c) for c in PALETTE[COPPER]), max(1, round(width)))
    cv2.fillPoly(picture, rings(traced["plating"]) + rings(traced["frame"]), _PLATING)
    cv2.fillPoly(picture, [np.array(ring, np.int32).reshape(-1, 1, 2) for ring in traced["solder"]], tuple(int(c) for c in PALETTE[METAL]))
    for x, y in traced["pads"]:
        cv2.circle(picture, (int(x), int(y)), max(1, round(traced["pad_radius"])), tuple(int(c) for c in PALETTE[METAL]), -1)
    stroke = max(1, round(traced["silk_width"]))
    for line in traced["silk"]:
        cv2.polylines(picture, [np.round(np.array(line)).astype(np.int32).reshape(-1, 1, 2)], False, _INK, stroke)
    for label in traced["labels"]:
        for line in font.text_lines(label["text"], tuple(label["at"]), label["size"], label["angle"], label["advance"]):
            cv2.polylines(picture, [np.round(np.array(line)).astype(np.int32).reshape(-1, 1, 2)], False, _INK, stroke)
    return picture


def _tracing(lab: np.ndarray, config: dict[str, Any], with_paint: bool) -> np.ndarray:
    """Every traced region's picture, with the paint or without."""
    from .trace import trace

    picture = np.zeros((*lab.shape[:2], 3), np.uint8)
    for region in config["regions"].values():
        read = region if with_paint else {key: value for key, value in region.items() if key != "paint"}
        traced = trace(lab, read, configs.thresholds(config, region))
        # Each region's picture where its own board is: its box, inside its traced edge.
        x, y, width, height = region["board"]
        where = np.zeros(lab.shape[:2], np.uint8)
        where[y : y + height, x : x + width] = 1
        if traced["outline"]:
            edge = np.zeros_like(where)
            cv2.fillPoly(edge, [np.array(traced["outline"], np.int32).reshape(-1, 1, 2)], 1)
            where &= edge
        picture[where.astype(bool)] = render(traced, lab.shape)[where.astype(bool)]
    return picture


def _crop(picture: np.ndarray, box: tuple[int, int, int, int]) -> np.ndarray:
    """A box of a picture, enlarged 1 to 8 times to be at least _WIDE."""
    x, y, width, height = box
    zoom = min(8, max(1, -(-_WIDE // width)))
    return cv2.resize(picture[y : y + height, x : x + width], None, fx=zoom, fy=zoom, interpolation=cv2.INTER_NEAREST)


def places(kept: np.ndarray) -> list[tuple[tuple[int, int, int, int], int]]:
    """The painted places: the box round each group of paint within
    2 * _MARGIN of itself, _MARGIN wider each way, and how many pixels of it are painted."""
    near = cv2.dilate((kept != NONE).astype(np.uint8), np.ones((2 * _MARGIN + 1,) * 2, np.uint8))
    count, labels, stats, _ = cv2.connectedComponentsWithStats(near, connectivity=8)
    found = []
    for group in range(1, count):
        x, y, width, height = (int(stats[group, key]) for key in (cv2.CC_STAT_LEFT, cv2.CC_STAT_TOP, cv2.CC_STAT_WIDTH, cv2.CC_STAT_HEIGHT))
        found.append(((x, y, width, height), int(((labels == group) & (kept != NONE)).sum())))
    return found


def sheet(image: np.ndarray, config: dict[str, Any], out: Path) -> int:
    """Writes contact sheets (sheet-N.png, _ROWS places to a sheet) of every
    painted place: the photograph, the tracing without the paint, and with
    it. Returns how many places."""
    kept = next((region["paint"] for region in config["regions"].values() if "paint" in region), None)
    out.mkdir(parents=True, exist_ok=True)
    for old in out.glob("sheet-*.png"):
        old.unlink()
    if kept is None:
        return 0
    lab = cv2.cvtColor(image, cv2.COLOR_BGR2LAB)
    before, after = _tracing(lab, config, False), _tracing(lab, config, True)
    rows = []
    for number, (box, pixels) in enumerate(places(kept), 1):
        row = np.hstack([_crop(image, box), _crop(before, box), _crop(after, box)])
        caption = np.zeros((22, row.shape[1], 3), np.uint8)
        cv2.putText(caption, f"{number}. {pixels} pixels painted in {list(box)}", (4, 16), cv2.FONT_HERSHEY_SIMPLEX, 0.45, (255, 255, 255), 1, cv2.LINE_AA)
        rows.append(np.vstack([caption, row]))
    for page in range(0, len(rows), _ROWS):
        across = max(row.shape[1] for row in rows[page : page + _ROWS])
        padded = [np.pad(row, ((0, 0), (0, across - row.shape[1]), (0, 0))) for row in rows[page : page + _ROWS]]
        cv2.imwrite(str(out / f"sheet-{page // _ROWS + 1}.png"), np.vstack(padded))
    return len(rows)


def main(argv: list[str]) -> None:
    if len(argv) != 5 or argv[1] not in ("export", "accept", "sheet"):
        sys.exit("usage: paint-board.py export|accept|sheet CONFIG PHOTO OUT")
    try:
        config = configs.load(Path(argv[2]))
    except configs.ConfigError as error:
        sys.exit(f"paint-board: {argv[2]}: {error}")
    out = Path(argv[4])
    try:
        if argv[1] == "accept":
            kept, inexact = accept(out, configs.paint_path(Path(argv[2])))
            print(f"paint-board: {kept} painted pixels kept in {configs.paint_path(Path(argv[2]))}")
            if inexact:
                print(f"paint-board: {inexact} of them were not one of the three colours and took the nearest: paint with a hard pencil, not a soft brush")
            return
        image = photograph(config, argv[3])
        if image is None:
            sys.exit(f"paint-board: cannot read {argv[3]}")
        attach(config, image.shape)
        if argv[1] == "export":
            for path in export(image, config, out):
                print(f"paint-board: {path}")
        else:
            print(f"paint-board: {sheet(image, config, out)} painted places drawn in {out}")
    except PaintError as error:
        sys.exit(f"paint-board: {error}")
