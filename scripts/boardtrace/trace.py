"""The whole trace of a board, and its command line (scripts/trace-board.py).

    python trace-board.py CONFIG PHOTO OUT.ts [DEBUG.png]

The generated module holds everything in the photograph's own pixels; the
web app scales it, all by one factor, onto its drawing of the board, so the
drawing is the board to scale. With DEBUG.png, what was traced is drawn over
the photograph, to tune a new board's thresholds by eye.
"""

import sys
from pathlib import Path
from typing import Any

import cv2
import numpy as np

from . import config as configs
from . import font, paint
from .copper import bridge, carried, founded, outlines, rounded, split, traces, widths
from .emit import module
from .geometry import squared_ring
from .labels import fit, inside_any, mask_of
from .masks import bodies, copper_mask, copper_raw, erased, frame, hidden, ink, labelled, patches, printing, region_board
from .pads import contacts, fills, legs, pads, solder, soldered
from .photo import photograph
from .silk import graphics, off_pads, off_parts, off_solder
from .skeleton import track_width


def reading(lab: np.ndarray, region: dict[str, Any], t: dict[str, Any]) -> dict[str, Any]:
    """How a traced region's photograph is read, before any of it is drawn:
    its board, its traced edge, its bare metal, its copper, a solder side's
    fills, and its pads with their radius; as its paint has them, if the
    board has paint (`paint.painted`)."""
    board, outline, metal = region_board(lab, region, t)
    covered = hidden(lab, board, t)
    # Cleaned after it is carried: a speck of copper seen through a letter
    # is copper, not a speck, once the letter round it is.
    seen = copper_raw(lab, board & ~covered, t)
    copper = copper_mask(founded(carried(seen, covered, board, t["hidden_reach"], t["hidden_bordered"]), seen, covered, t))
    # A region that asks for its solder as shapes has no pads beside them.
    solder_side = region.get("solder", False)
    filled = fills(lab, board, t) if solder_side else np.zeros(board.shape, bool)
    pads_found, pad_radius = ([], 0.0) if solder_side else pads(lab, board, t)
    # Ink can be solder's colour, and a letter's loop as round as a pad: a
    # reviewed label's box holds text, so nothing found in it is a pad.
    text_boxes = labelled(lab.shape, region)
    read = {"board": board, "outline": outline, "metal": metal, "copper": copper, "filled": filled,
            "pads": [(x, y) for x, y in pads_found if not text_boxes[y, x]], "pad_radius": pad_radius}
    return read if region.get("paint") is None else paint.painted(read, region["paint"], t["pad_area"][1], solder_side)


def trace(lab: np.ndarray, region: dict[str, Any], t: dict[str, Any]) -> dict[str, Any]:
    """A region's copper, pads and printing, traced from the photograph; none where it asks for none."""
    if not region.get("trace", False):
        return {"outline": [], "contacts": [], "plating": [], "frame": [], "patches": [], "pours": [], "traces": [], "trace_widths": [], "track_width": 0.0, "pads": [], "pad_radius": 0.0, "solder": [],
                "silk": [], "silk_width": 0.0, "labels": [], "legs": [[] for _ in region.get("parts", [])], "pour_mask": None}
    read = reading(lab, region, t)
    board, outline, metal, filled = read["board"], read["outline"], read["metal"], read["filled"]
    pads_found, pad_radius = read["pads"], read["pad_radius"]
    pour, tracks = split(read["copper"], t)
    # A board laid out by hand has no square legs to find: its copper's
    # edges are curves, drawn as the photograph has them, rounded of grain.
    curved = region.get("curved", False)
    if curved:
        pour = rounded(pour, t["pour_smooth"])
    strokes = ink(lab, board, region, t)
    # Erased printing is still ink: the pour runs on under it, closed over
    # its letters, and nothing in it is a pad or a track.
    gone = erased(lab.shape, region)
    if gone.any():
        letters = cv2.morphologyEx(pour.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((8 * t["silk_stroke"] + 1,) * 2, np.uint8))
        pour = pour | (letters.astype(bool) & gone & board)
        tracks = tracks & ~gone
        pads_found = [(x, y) for x, y in pads_found if not gone[y, x]]
    # The labels are fitted to all the ink, faint as well; what they cover is
    # text, and the rest of the printing is graphics.
    faint = ink(lab, board, region, t, faint=True)
    fitted = [fit(label, faint) for label in region.get("labels", [])]
    text = mask_of(fitted, strokes.shape, t["label_margin"])
    drawn = off_solder(strokes & ~text, solder(lab, board, t), t["silk_pad"], t["solder_open"], t["solder_hole"])
    joints = legs(lab, board, region.get("parts", []), t)
    # A leg's joint that is round enough to be found as a pad is the part's, drawn with it.
    taken = [joint for part in joints for joint in part]
    drawn = off_pads(drawn, soldered(lab, board, region, t)[0], pad_radius + 2 * t["silk_pad"])
    drawn = off_parts(drawn, bodies(lab, board, t), t["silk_pad"], t["silk_cut"], t["silk_gap"])
    pads_found = [
        (x, y) for x, y in pads_found
        if all(np.hypot(x - jx, y - jy) > 2 * pad_radius for jx, jy in taken)
    ]
    lines = bridge(traces(tracks, t), printing(lab, board, pads_found, t), t["max_bridge"])
    usual = track_width(tracks)
    return {
        "outline": [] if outline is None else outline.tolist(),
        "contacts": contacts(lab, board, t) if region.get("contacts", False) else [],
        "plating": [
            [squared_ring(ring, t["metal_simplify"], t["metal_snap"], t["metal_merge"], t["metal_corner"], t["metal_bump"])
             for ring in shape]
            for shape in outlines(metal, t["metal_close"] ** 2, 0)
        ],
        "frame": [
            [squared_ring(ring, t["metal_simplify"], t["metal_snap"], t["metal_merge"], t["metal_corner"], t["metal_bump"])
             for ring in shape]
            for shape in outlines(frame(lab, region, outline, t), t["metal_close"] ** 2, 0)
        ],
        "patches": [
            [squared_ring(ring, t["pour_simplify"], t["pour_snap"], t["pour_merge"], t["pour_corner"], t["pour_bump"])
             for ring in shape]
            for shape in outlines(patches(lab, board, region, t), t["min_silk"], 0)
        ],
        "pours": outlines(pour, t["min_pour"] / 10, t["pour_simplify"]) if curved else [
            rings for rings in (
                [squared for squared in (
                    squared_ring(ring, t["pour_simplify"], t["pour_snap"], t["pour_merge"], t["pour_corner"], t["pour_bump"])
                    for ring in shape
                ) if len(squared) >= 3]
                for shape in outlines(pour, t["min_pour"] / 10, 0)
            ) if rings
        ],
        "traces": lines,
        "trace_widths": widths(lines, tracks, t["simplify"], usual),
        "track_width": usual,
        "pads": pads_found,
        "pad_radius": pad_radius,
        "solder": [shape[0] for shape in outlines(filled, t["pad_area"][0], t["solder_simplify"])],
        # What is left of a label's ink round its fitted strokes is not graphics.
        "silk": [shape for shape in graphics(drawn, t) if not inside_any(shape, fitted, 0.15)],
        "silk_width": track_width(strokes),
        "labels": fitted,
        "legs": joints,
        "pour_mask": pour,
    }


# A fitted label's fields, in the order the generated module lists them.
LABEL_KEYS = ("text", "at", "size", "angle", "advance", "width", "fit")


def board(region: dict[str, Any], traced: dict[str, Any]) -> dict[str, Any]:
    """A region as a TracedBoard: what was measured by hand, with what was traced here."""
    pads_found = {tuple(pad) for pad in region.get("pads", [])} | set(traced["pads"])
    return {
        "places": region["places"],
        "marks": region.get("marks", {}),
        "holes": region.get("holes", []),
        "screws": region.get("screws", []),
        "parts": [part | ({"legs": [list(joint) for joint in joints]} if joints else {})
                  for part, joints in zip(region.get("parts", []), traced["legs"])],
        "outline": traced["outline"],
        "contacts": traced["contacts"],
        "plating": [[ring.tolist() for ring in shape] for shape in traced["plating"]],
        "frame": [[np.round(ring, 1).tolist() for ring in shape] for shape in traced["frame"]],
        "patches": [[np.round(ring, 1).tolist() for ring in shape] for shape in traced["patches"]],
        "pours": [[np.round(ring, 1).tolist() for ring in shape] for shape in traced["pours"]],
        "traces": [line.tolist() for line in traced["traces"]],
        "traceWidths": traced["trace_widths"],
        "trackWidth": traced["track_width"],
        "pads": [list(pad) for pad in sorted(pads_found)],
        "padRadius": traced["pad_radius"],
        "curved": region.get("curved", False),
        "solder": [ring.tolist() for ring in traced["solder"]],
        "silk": [line.tolist() for line in traced["silk"]],
        "silkWidth": traced["silk_width"],
        "labels": [{key: label[key] for key in LABEL_KEYS if key in label} for label in traced["labels"]],
    }


def draw_debug(debug: np.ndarray, traced: dict[str, Any]) -> None:
    """What was traced, drawn over the darkened photograph."""
    debug[traced["pour_mask"]] = (40, 110, 40)
    if traced["outline"]:
        cv2.polylines(debug, [np.array(traced["outline"], np.int32).reshape(-1, 1, 2)], True, (255, 160, 60), 3)
    for shape in traced["plating"] + traced["frame"]:
        cv2.polylines(debug, [np.round(ring).astype(np.int32).reshape(-1, 1, 2) for ring in shape], True, (255, 255, 0), 3)
    for quad in traced["contacts"]:
        cv2.polylines(debug, [np.array(quad, np.int32).reshape(-1, 1, 2)], True, (60, 200, 255), 3)
    for line in traced["traces"]:
        cv2.polylines(debug, [line.reshape(-1, 1, 2)], False, (80, 255, 255), 2)
    for shape in traced["pours"]:
        cv2.polylines(debug, [np.round(ring).astype(np.int32).reshape(-1, 1, 2) for ring in shape], True, (60, 200, 60), 2)
    cv2.polylines(debug, [ring.reshape(-1, 1, 2) for ring in traced["solder"]], True, (255, 80, 255), 2)
    for x, y in traced["pads"]:
        cv2.circle(debug, (x, y), 14, (255, 80, 255), 3)
    for line in traced["silk"]:
        cv2.polylines(debug, [np.round(line).astype(np.int32).reshape(-1, 1, 2)], False, (255, 255, 255), 2)
    for label in traced["labels"]:
        lines = font.text_lines(label["text"], tuple(label["at"]), label["size"], label["angle"], label["advance"])
        for line in lines:
            points = np.round(np.array(line) * 4).astype(np.int32).reshape(-1, 1, 2)
            cv2.polylines(debug, [points], False, (80, 80, 255), 2, cv2.LINE_AA, shift=2)


def main(argv: list[str]) -> None:
    try:
        config = configs.load(Path(argv[1]))
    except configs.ConfigError as error:
        sys.exit(f"trace-board: {argv[1]}: {error}")
    image = photograph(config, argv[2])
    if image is None:
        sys.exit(f"trace-board: cannot read {argv[2]}")
    try:
        paint.attach(config, image.shape)
    except paint.PaintError as error:
        sys.exit(f"trace-board: {error}")
    lab = cv2.cvtColor(image, cv2.COLOR_BGR2LAB)
    debug = image // 3 if len(argv) > 4 else None
    regions = {}
    for name, region in config["regions"].items():
        traced = trace(lab, region, configs.thresholds(config, region))
        regions[name] = board(region, traced)
        print(
            f"trace-board: {config['name']} {name}: {len(traced['pours'])} pours, "
            f"{len(traced['traces'])} tracks, {len(traced['pads'])} pads, "
            f"{len(traced['silk'])} pieces of printing traced, {len(traced['labels'])} labels fitted"
        )
        if debug is not None and traced["pour_mask"] is not None:
            draw_debug(debug, traced)
    Path(argv[3]).write_text(module(config, regions), encoding="utf-8", newline="\n")
    if debug is not None:
        cv2.imwrite(argv[4], debug)
