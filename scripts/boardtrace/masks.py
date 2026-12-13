"""What the photograph shows where, as masks: the board, its copper, its white printing.

Colours are CIE Lab as OpenCV stores it (each channel 0 to 255, a and b
neutral at 128). Copper under green soldermask shows yellower than the bare
board round it (b of about 150 against 130), in a part's shadow as well as in
light. The white printing is as light as the brightest solder but a little
bluer (b of about 128 against 135); anything white much thicker than a stroke
is a part's body, not ink.
"""

from typing import Any

import cv2
import numpy as np
from scipy.ndimage import binary_fill_holes
from skimage.morphology import reconstruction, remove_small_objects
from .geometry import squared_ring

Box = tuple[int, int, int, int]


def board_mask(shape: tuple[int, ...], region: dict[str, Any], outline: np.ndarray | None = None) -> np.ndarray:
    """Where the photograph shows a region's board: its box, inside its
    traced edge where it has one, less what is not board or lies beside it."""
    mask = np.zeros(shape[:2], bool)
    x, y, width, height = region["board"]
    mask[y : y + height, x : x + width] = True
    if outline is not None and len(outline):
        mask &= inside(shape, outline)
    for x, y, width, height in region.get("not_board", []) + region.get("beside", []):
        mask[y : y + height, x : x + width] = False
    return mask


def inside(shape: tuple[int, ...], outline: np.ndarray) -> np.ndarray:
    """Where the photograph is inside a traced edge."""
    filled = np.zeros(shape[:2], np.uint8)
    cv2.fillPoly(filled, [outline.astype(np.int32).reshape(-1, 1, 2)], 1)
    return filled.astype(bool)


def outline_box(region: dict[str, Any]) -> Box:
    """The box a region's edge is traced in: its `outline` if that is a box, else its board box."""
    x, y, width, height = region["outline"] if isinstance(region.get("outline"), list) else region["board"]
    return x, y, width, height


def edge(lab: np.ndarray, region: dict[str, Any], t: dict[str, Any]) -> np.ndarray:
    """The board's edge, as a polygon in the photograph's pixels, for a board
    photographed on a plain background: the biggest piece of the box it is
    traced in (the region's `outline` if that is a box, else its board box)
    unlike the colour at the box's corners, its holes filled, less what the
    region says lies `beside` the board: something else on the background
    (a metal can mounted off the board's edge), which is as unlike it. A
    `mounted` board has no plain background round it (it sits in a can, or
    on another board): its edge is where its soldermask's green ends, the
    solder and parts on it closed over, and so are the bites out of it
    where a tab or a joint lies across it: what a square edge_bump pixels
    each way closes, in pieces no bigger than half that square, as a wall
    standing along the edge is longer."""
    x, y, width, height = outline_box(region)
    box = lab[y : y + height, x : x + width]
    mounted = region.get("mounted", False)
    if mounted:
        board = (box[..., 1].astype(int) < t["board_a"]).astype(np.uint8)
    else:
        board = (np.linalg.norm(box.astype(float) - plain(box), axis=2) > t["edge_distance"]).astype(np.uint8)
    for left, top, across, down in region.get("beside", []):
        board[max(top - y, 0) : max(top - y + down, 0), max(left - x, 0) : max(left - x + across, 0)] = 0
    if mounted:
        disc = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (t["metal_close"],) * 2)
        board = binary_fill_holes(cv2.morphologyEx(board, cv2.MORPH_CLOSE, disc)).astype(np.uint8)
        reach = 2 * t["edge_bump"] + 1
        closed = cv2.morphologyEx(np.pad(board, reach), cv2.MORPH_CLOSE, np.ones((reach, reach), np.uint8))
        bites = closed[reach:-reach, reach:-reach] & (1 - board)
        count, pieces, stats, _ = cv2.connectedComponentsWithStats(bites)
        small = np.flatnonzero(stats[:, cv2.CC_STAT_AREA] <= reach * reach / 2)
        board |= np.isin(pieces, small[small > 0]).astype(np.uint8)
    board = cv2.morphologyEx(board, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
    count, labels, stats, _ = cv2.connectedComponentsWithStats(board)
    if count < 2:
        return np.zeros((0, 2), np.int32)
    biggest = 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))
    contours, _ = cv2.findContours((labels == biggest).astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    outline = cv2.approxPolyDP(max(contours, key=cv2.contourArea), t["edge_simplify"], True)
    return outline.reshape(-1, 2) + np.array([x, y])


def plain(box: np.ndarray) -> np.ndarray:
    """The colour of the plain background a box of the photograph stands on: that at its corners."""
    return np.median(np.array([box[0, 0], box[0, -1], box[-1, 0], box[-1, -1]]).astype(float), axis=0)


def frame(lab: np.ndarray, region: dict[str, Any], outline: np.ndarray | None, t: dict[str, Any]) -> np.ndarray:
    """The bare metal a board is mounted in (a can's walls, its brackets,
    the barrels of its jacks), in the boxes the region's `frame` names,
    outside the board's edge: neutral and no darker than metal, as plating
    is, and unlike the photograph's plain background, which shows through
    its holes; its specks and seams closed, and so is whatever else is not
    metal's colour inside it (glare, a stain): a hole is kept only where
    most of it is the background's colour itself. Nothing where it names
    none."""
    mask = boxes_mask(lab.shape, region, region.get("frame", []))
    if not mask.any():
        return mask
    if outline is not None and len(outline):
        mask &= ~inside(lab.shape, outline)
    light, green, yellow = (lab[..., i].astype(int) for i in range(3))
    distance = np.linalg.norm(lab.astype(float) - plain(lab), axis=2)
    apart = distance > t["edge_distance"]
    grey = apart & (green >= t["metal_a"]) & (yellow <= t["metal_b"]) & (light >= t["metal_l"][0]) & mask
    disc = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (t["metal_close"],) * 2)
    metal = cv2.morphologyEx(grey.astype(np.uint8), cv2.MORPH_CLOSE, disc)
    # A can's wall, seen edge on, is narrower than any plating: only specks are opened away.
    metal = cv2.morphologyEx(metal, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    count, holes, stats, _ = cv2.connectedComponentsWithStats(1 - metal)
    through = np.bincount(holes[distance <= 1], minlength=count) > stats[:, cv2.CC_STAT_AREA] / 2
    # What reaches out of the boxes is not a hole in the metal, but what lies round it.
    through |= np.bincount(holes[~mask], minlength=count) > 0
    metal = (metal.astype(bool) | ~through[holes]) & mask
    return remove_small_objects(metal, max_size=t["min_metal"])


def squared_edge(outline: np.ndarray, t: dict[str, Any]) -> np.ndarray:
    """A board's traced edge with its legs made square, as a pour's are
    (edge_snap, edge_merge, edge_corner, edge_bump), in a photograph already
    set upright: a board is cut along straight lines, and what stands a
    little out of one, or bites a little into it, is a part overhanging the
    edge or its shadow."""
    if len(outline) < 3:
        return outline
    squared = squared_ring(outline.astype(float), t["edge_simplify"], t["edge_snap"], t["edge_merge"], t["edge_corner"], t["edge_bump"])
    return np.round(squared).astype(np.int32)


def region_board(
    lab: np.ndarray, region: dict[str, Any], t: dict[str, Any]
) -> tuple[np.ndarray, np.ndarray | None, np.ndarray]:
    """A region's board mask, its traced edge where the region asks for one,
    and its bare metal (`plating`). The metal is drawn as metal, so the
    board where copper, pads and printing are traced is the rest."""
    traced = region.get("outline", False) is not False or region.get("mounted", False)
    outline = squared_edge(edge(lab, region, t), t) if traced else None
    metal = plating(lab, region, outline, t)
    return board_mask(lab.shape, region, outline) & ~metal, outline, metal


def copper_raw(lab: np.ndarray, board: np.ndarray, t: dict[str, Any]) -> np.ndarray:
    """Every pixel coloured like copper under soldermask, as it is: what the
    tracing is measured against (scripts/review-board.py)."""
    light, green, yellow = (lab[..., i].astype(int) for i in range(3))
    return (yellow > t["copper_b"]) & (light > t["copper_l"]) & (green < t["copper_a"]) & board


def copper_mask(raw: np.ndarray) -> np.ndarray:
    """Copper cleaned of specks and pinholes. The closing is small, as the
    channels between a bus's tracks are narrow."""
    opened = cv2.morphologyEx(raw.astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    closed = cv2.morphologyEx(opened, cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8))
    return remove_small_objects(closed.astype(bool), max_size=150)


def hidden(lab: np.ndarray, board: np.ndarray, t: dict[str, Any]) -> np.ndarray:
    """Where something lies over the board, so that the photograph does not
    show whether there is copper: a part, its legs, solder, the printing.
    None of them is green, as the board is under its soldermask, copper or
    not, in shade as well as in light; the printing is also lighter than any
    board, and a thin stroke of it, tinted by the board round it, is still
    ink's colour (`white`). Their soft edges, hidden_margin pixels round them, are hidden as
    well; and within hidden_halo pixels of them, where each lies in its own
    shadow and its blurred edge, only copper is taken as seen: board that
    looks bare there may be copper in the dark."""
    light, green = lab[..., 0].astype(int), lab[..., 1].astype(int)
    over = ((green > t["board_a"]) | (light > t["print_l"])) & board | white(lab, board, t)
    over = cv2.morphologyEx(over.astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))

    def within(distance: int) -> np.ndarray:
        disc = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * distance + 1,) * 2)
        return cv2.dilate(over, disc).astype(bool)

    return (within(t["hidden_margin"]) | (within(t["hidden_halo"]) & ~copper_raw(lab, board, t))) & board


def patches(lab: np.ndarray, board: np.ndarray, region: dict[str, Any], t: dict[str, Any]) -> np.ndarray:
    """The printing that is a filled shape and not a line, in the places or
    boxes the region's `patches` names: what is coloured as ink there and
    thicker than a stroke, out to its own edge, so its corners stay sharp.
    Elsewhere white that thick is a part's body, and only the config can
    say which a photograph shows."""
    named = boxes_mask(lab.shape, region, region.get("patches", []))
    if not named.any():
        return named
    ink_there = (white(lab, board, t) & named).astype(np.uint8)
    size = 2 * t["silk_stroke"] + 1
    disc = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (size, size))
    thick = cv2.dilate(cv2.morphologyEx(ink_there, cv2.MORPH_OPEN, disc), disc)
    return (thick & ink_there).astype(bool)


def bodies(lab: np.ndarray, board: np.ndarray, t: dict[str, Any]) -> np.ndarray:
    """The bodies of the parts on the board: what is not green, nor ink, and
    thicker than any stroke of ink or a part's leg."""
    over = (lab[..., 1].astype(int) > t["board_a"]) & board & ~white(lab, board, t)
    size = 2 * t["silk_stroke"] + 1
    disc = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (size, size))
    return cv2.morphologyEx(over.astype(np.uint8), cv2.MORPH_OPEN, disc).astype(bool)


def plating(lab: np.ndarray, region: dict[str, Any], outline: np.ndarray | None, t: dict[str, Any]) -> np.ndarray:
    """The board's bare metal (tinned copper, where a shield is soldered on)
    in the places or boxes the region's `plating` names, inside its edge
    where it has one: neutral grey, its specks closed and its holes filled,
    as the drawing draws the holes, and so are the rings round them where
    they reach its edge, and so is a hole open only to where the box its
    edge is traced in cuts the board; but board at least `metal_close`
    pixels wide inside it, away from the holes and screws (a keyhole slot),
    is kept, as far as it runs. Nothing where it names none. Within
    `metal_edge` pixels of its edge, where the board blends with a light
    background into a line of grey, the metal is only what joins the metal
    inside without crossing anything that is not grey, so closing does not
    join that line to the metal across the board's rim."""
    # An erased mark is ink on the board, as grey as metal where it is thick.
    mask = boxes_mask(lab.shape, region, region.get("plating", [])) & ~erased(lab.shape, region)
    if not mask.any():
        return mask
    rim = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * t["metal_edge"] + 1,) * 2)
    within = mask
    if outline is not None and len(outline):
        mask &= inside(lab.shape, outline)
        within = mask & cv2.erode(inside(lab.shape, outline).astype(np.uint8), rim).astype(bool)
    light, green, yellow = (lab[..., i].astype(int) for i in range(3))
    low, high = t["metal_l"]
    grey = (green >= t["metal_a"]) & (yellow <= t["metal_b"]) & (light >= low) & (light <= high) & mask
    metal = grey & within
    metal |= metal_rings(metal, region, t["metal_ring"])
    disc = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (t["metal_close"],) * 2)
    metal = cv2.morphologyEx(metal.astype(np.uint8), cv2.MORPH_CLOSE, disc)
    metal = cv2.morphologyEx(metal, cv2.MORPH_OPEN, disc)
    metal = metal.astype(bool) | (cv2.dilate(metal, rim).astype(bool) & grey)
    filled = _filled(metal, region, outline)
    away = np.ones_like(metal, np.uint8)
    for x, y, *_ in region.get("holes", []) + region.get("screws", []):
        cv2.circle(away, (x, y), t["metal_ring"], 0, -1)
    board = filled & ~metal & (green < t["metal_a"])
    wide = cv2.morphologyEx((board & away.astype(bool)).astype(np.uint8), cv2.MORPH_OPEN, disc)
    # A slot runs on, through the board it is cut in, to the hole it leads to.
    slots = reconstruction(wide, board.astype(np.uint8), method="dilation").astype(bool)
    return remove_small_objects(filled & ~slots & mask, max_size=t["min_metal"])


def _filled(metal: np.ndarray, region: dict[str, Any], outline: np.ndarray | None) -> np.ndarray:
    """The metal with its holes filled, counting as closed the sides of the
    box its edge is traced in where the traced edge meets them: there the
    board runs on past the box, so a hole open only to them is a hole."""
    padded = np.pad(metal, 1)
    if outline is not None and len(outline):
        board = np.pad(inside(metal.shape, outline), 1)
        x, y, width, height = outline_box(region)
        left, top = max(x, 0) + 1, max(y, 0) + 1
        right, bottom = min(x + width, metal.shape[1]), min(y + height, metal.shape[0])
        padded[top - 1, left : right + 1] |= board[top, left : right + 1]
        padded[bottom + 1, left : right + 1] |= board[bottom, left : right + 1]
        padded[top : bottom + 1, left - 1] |= board[top : bottom + 1, left]
        padded[top : bottom + 1, right + 1] |= board[top : bottom + 1, right]
    return binary_fill_holes(padded)[1:-1, 1:-1]


def metal_rings(metal: np.ndarray, region: dict[str, Any], radius: int) -> np.ndarray:
    """Each of the region's holes and screws out to `radius` pixels, where
    at least half of what lies just beyond it is metal: a hole plated
    through the metal, drawn with its ring, whose ring of board would
    otherwise bite a notch out of an edge that runs straight."""
    rings = np.zeros_like(metal, dtype=bool)
    if radius <= 0:
        return rings
    height, width = metal.shape
    reach = radius + 6
    for x, y, *_ in region.get("holes", []) + region.get("screws", []):
        left, top = max(x - reach, 0), max(y - reach, 0)
        window = metal[top:y + reach + 1, left:x + reach + 1]
        if window.size == 0:
            continue
        rows, columns = np.ogrid[top - y:top - y + window.shape[0], left - x:left - x + window.shape[1]]
        distance = np.hypot(rows, columns)
        beyond = (distance > radius + 1) & (distance <= reach) & (rows + y < height) & (columns + x < width)
        if beyond.any() and window[beyond].mean() >= 0.5:
            rings[top:top + window.shape[0], left:left + window.shape[1]] |= distance <= radius
    return rings


def printing(lab: np.ndarray, board: np.ndarray, pads_found: list[tuple[int, int]], t: dict[str, Any]) -> np.ndarray:
    """The board's white printing, which hides the copper under it; the pads,
    which are as light, are left out, so no track is carried through one."""
    light, green, yellow = (lab[..., i].astype(int) for i in range(3))
    mask = (light > t["print_l"]) & (np.abs(green - 128) < 10) & (np.abs(yellow - 130) < 14) & board
    mask = cv2.dilate(mask.astype(np.uint8), np.ones((3, 3), np.uint8))
    for x, y in pads_found:
        cv2.circle(mask, (x, y), 16, 0, -1)
    return mask.astype(bool)


def boxes_mask(shape: tuple[int, ...], region: dict[str, Any], entries: list[Any]) -> np.ndarray:
    """Where the photograph is inside any of `entries`: the region's places by name, or boxes."""
    mask = np.zeros(shape[:2], bool)
    for entry in entries:
        x, y, w, h = region["places"][entry] if isinstance(entry, str) else entry
        mask[max(y, 0) : y + h, max(x, 0) : x + w] = True
    return mask


def erased(shape: tuple[int, ...], region: dict[str, Any]) -> np.ndarray:
    """Where the config erases printing (`erased`: marks the drawing leaves
    out, such as a maker's): not drawn, but ink all the same, so the copper
    runs on under it and nothing in it is a pad or a track."""
    return boxes_mask(shape, region, region.get("erased", []))


def labelled(shape: tuple[int, ...], region: dict[str, Any]) -> np.ndarray:
    """Where the region's reviewed labels are: printed, whatever is round
    them (a label is printed on bare metal, or beside a part drawn over)."""
    return boxes_mask(shape, region, [label["box"] for label in region.get("labels", [])])


def unprinted_boxes(region: dict[str, Any], t: dict[str, Any]) -> list[Box]:
    """The boxes the config says hold no printing to draw: the places of the
    parts drawn over it, with a margin where their metal edges catch the
    light, boxes round marks the drawing leaves out, and what it erases."""
    margin = t["unprinted_margin"]
    boxes = [tuple(region["places"][entry] if isinstance(entry, str) else entry) for entry in region.get("erased", [])]
    for entry in region.get("unprinted", []):
        if isinstance(entry, str):
            x, y, w, h = region["places"][entry]
            boxes.append((x - margin, y - margin, w + 2 * margin, h + 2 * margin))
        else:
            x, y, w, h = entry
            boxes.append((x, y, w, h))
    return boxes


def white(lab: np.ndarray, board: np.ndarray, t: dict[str, Any], faint: bool = False) -> np.ndarray:
    """Every pixel coloured like the printing's ink, on the board. With
    faint, also ink in shade: as neutral, and much lighter than the board
    round it (a white top-hat as wide as silk_contrast_reach) though darker
    than silk_l, which also catches the bright rims of solder."""
    light, green, yellow = (lab[..., i].astype(int) for i in range(3))
    lit = light > t["silk_l"]
    if faint:
        disc = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (t["silk_contrast_reach"],) * 2)
        contrast = cv2.morphologyEx(lab[..., 0], cv2.MORPH_TOPHAT, disc).astype(int)
        lit |= (contrast > t["silk_contrast"]) & (light > t["silk_faint_l"])
    return (
        lit
        & (green >= t["silk_a"][0]) & (green <= t["silk_a"][1])
        & (yellow >= t["silk_b"][0]) & (yellow <= t["silk_b"][1])
        & board
    )


def ink(lab: np.ndarray, board: np.ndarray, region: dict[str, Any], t: dict[str, Any],
        faint: bool = False) -> np.ndarray:
    """The white printing's strokes, but none where the config says it is not
    to be drawn: under the parts the drawing draws over it, or round marks it
    leaves out, except in a reviewed label's box, which is printed, but never
    what it erases. With faint, ink in shade as well (see `white`): for
    finding and fitting labels, whose shapes are known, not for tracing
    graphics."""
    printed = labelled(lab.shape, region)
    if t["edge_margin"] > 0:
        disc = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * t["edge_margin"] + 1,) * 2)
        board = cv2.erode(board.astype(np.uint8), disc, borderValue=0).astype(bool)
    drawn = ~(boxes_mask(lab.shape, region, [list(box) for box in unprinted_boxes(region, t)]) & ~printed)
    drawn &= ~erased(lab.shape, region)
    shaded = white(lab, board | printed, t, faint=True) & drawn
    mask = (shaded if faint else white(lab, board | printed, t) & drawn).astype(np.uint8)
    mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, np.ones((2, 2), np.uint8))
    if not faint:
        # A mark half in a part's shade is one mark: the ink in shade that
        # runs on from ink in the light is printing too, where at least a
        # third of the whole is in the light. Ink in shade alone is not
        # trusted, nor a glint with a long shaded tail: the rims of solder
        # and of plated pads look the same.
        shaded = cv2.morphologyEx(shaded.astype(np.uint8), cv2.MORPH_OPEN, np.ones((2, 2), np.uint8))
        count, pieces, stats, _ = cv2.connectedComponentsWithStats(shaded, connectivity=8)
        lit = np.bincount(pieces[mask > 0], minlength=count) >= stats[:, cv2.CC_STAT_AREA] / 3
        lit[0] = False
        mask |= lit[pieces].astype(np.uint8)
    # White thicker than a stroke is a part's body or a solder joint, not
    # ink; but only that part of it: an outline printed round a row of
    # joints runs into every one of them, and is still an outline.
    size = 2 * t["silk_stroke"] + 1
    thick = cv2.morphologyEx(mask, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (size, size)))
    mask &= 1 - cv2.dilate(thick, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (size, size)))
    count, labels, stats, _ = cv2.connectedComponentsWithStats(mask, connectivity=8)
    keep = stats[:, cv2.CC_STAT_AREA] >= t["min_silk"]
    keep[0] = False
    return keep[labels].astype(np.uint8)
