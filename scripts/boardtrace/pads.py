"""Solder pads and vias, round neutral blobs of a pad's size, and plated
contacts, gold rectangles such as an edge connector's fingers.

Solder is neutral where the board is green or yellow, at any lightness from
its shaded rim to its highlight; gold is light and yellow.
"""

from typing import Any

import cv2
import numpy as np
from scipy.ndimage import binary_fill_holes

from .copper import rounded


def solder(lab: np.ndarray, board: np.ndarray, t: dict[str, Any]) -> np.ndarray:
    """Every pixel coloured like solder: neutral grey, from its shade to its shine."""
    light, green, yellow = (lab[..., i].astype(int) for i in range(3))
    mask = (light >= t["solder_l"]) & board
    mask &= (green >= t["solder_a"][0]) & (green <= t["solder_a"][1])
    mask &= (yellow >= t["solder_b"][0]) & (yellow <= t["solder_b"][1])
    return mask


def fills(lab: np.ndarray, board: np.ndarray, t: dict[str, Any]) -> np.ndarray:
    """Every joint and fill of solder as it lies, where a region asks for
    its solder as shapes (solder): a board's solder side, where a joint is
    a cone of any size and several run together. Solder's shine reflects
    dark things, so a hole in it no bigger than a pad is filled (a bigger
    one is board ringed by joints); what is thinner than solder_open is a
    part's lead or a glint, not a joint, and less than a pad's least area
    is a speck. Solder sets round, so the mask's corners are rounded over
    solder_open pixels."""
    low, high = t["pad_area"]
    closed = cv2.morphologyEx(solder(lab, board, t).astype(np.uint8), cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
    count, holes, stats, _ = cv2.connectedComponentsWithStats(1 - closed)
    small = np.flatnonzero(stats[:, cv2.CC_STAT_AREA] <= high)
    filled = closed | np.isin(holes, small).astype(np.uint8)
    disc = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (t["solder_open"],) * 2)
    opened = cv2.morphologyEx(filled, cv2.MORPH_OPEN, disc)
    count, labels, stats, _ = cv2.connectedComponentsWithStats(rounded(opened, t["solder_open"]).astype(np.uint8))
    kept = np.flatnonzero(stats[:, cv2.CC_STAT_AREA] >= low)
    return np.isin(labels, kept[kept > 0])


def _round_blobs(mask: np.ndarray, whole: np.ndarray | None, t: dict[str, Any]) -> list[tuple[float, float, float]]:
    """The centre and radius of each blob of `mask` a pad's size and round
    enough; with `whole`, a mask these blobs were cut from, only those that
    are at least six tenths of the blob of it they were cut from."""
    count, labels, stats, centres = cv2.connectedComponentsWithStats(mask)
    least = np.zeros(count)
    if whole is not None:
        _, parents, parent_stats, _ = cv2.connectedComponentsWithStats(whole)
        # Each blob lies in one parent: the parent's label anywhere in it.
        parent = np.zeros(count, int)
        parent[labels.ravel()] = parents.ravel()
        least = 0.6 * parent_stats[parent, cv2.CC_STAT_AREA]
    low, high = t["pad_area"]
    found = []
    for index in range(1, count):
        width, height, area = stats[index, 2], stats[index, 3], stats[index, 4]
        if not low <= area <= high or area < least[index]:
            continue
        span = max(width, height)
        if min(width, height) / span >= t["pad_roundness"] and area / (np.pi * (span / 2) ** 2) >= t["pad_roundness"]:
            found.append((float(centres[index][0]), float(centres[index][1]), float(np.sqrt(area / np.pi))))
    return found


def pads(lab: np.ndarray, board: np.ndarray, t: dict[str, Any]) -> tuple[list[tuple[int, int]], float]:
    """The centres of round blobs of solder a pad's size (vias, and the pads
    beside parts), and their median radius, in pixels."""
    solder_mask = cv2.morphologyEx(solder(lab, board, t).astype(np.uint8), cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
    # A via whose hole is open shows as a ring of solder: fill it to a disc.
    filled = binary_fill_holes(solder_mask).astype(np.uint8)
    blobs = _round_blobs(filled, None, t)
    # Solder runs a little way down the track a joint is on, and a printed
    # line can touch it: neither is as thick as a joint (solder_open), so
    # an opening leaves the joint's own disc. Only where that disc is most
    # of the blob: a letter's loop, once filled, is as round, but the lesser
    # part of its letter.
    disc = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (t["solder_open"],) * 2)
    for x, y, radius in _round_blobs(cv2.morphologyEx(filled, cv2.MORPH_OPEN, disc), filled, t):
        if all(np.hypot(x - ox, y - oy) > radius + other for ox, oy, other in blobs):
            blobs.append((x, y, radius))
    found = sorted((int(round(x)), int(round(y))) for x, y, _ in blobs)
    radii = [radius for _, _, radius in blobs]
    return found, round(float(np.median(radii)), 1) if radii else 0.0


# The parts whose legs come down to the board beyond their bodies, one at each end.
LEGGED = ("resistor", "ceramic", "axial", "inductor", "ferrite")


def legs(lab: np.ndarray, board: np.ndarray, parts: list[dict[str, Any]], t: dict[str, Any]) -> list[list[tuple[int, int]]]:
    """Where each part's legs are soldered to the board, for the parts that
    lie along it with a leg at each end (`LEGGED`); none for the others. A
    joint half under its part, or run together with the leg, is no round
    blob, so `pads` misses it: but it is solder thicker than ink or a leg
    (solder_open). A part's joints are the two such blobs, from leg_near to
    leg_reach pixels from its middle, that it lies between: the line from
    one to the other runs within 30 degrees of the part's own, passes
    within leg_across pixels of its middle (a part's body leans off its
    footprint), and has the middle in its middle third; a ceramic disc's
    are at most leg_disc pixels apart, its holes being closer than a
    resistor's, or it would be given its neighbours'. Of several such
    pairs the one the part sits most squarely between is taken, as glare on
    a part's body is solder-coloured too, and the parts take their pairs in
    that order, squarest first, no joint being two parts'. A part has both
    its joints or none. A part whose config gives its `legs` keeps them: a
    joint under a leaning body, or run into a metal plate, is not to be
    found, and no other part is given the blobs at them."""
    near, reach, across = t["leg_near"], t["leg_reach"], t["leg_across"]
    found = [[(int(round(x)), int(round(y))) for x, y in part.get("legs", [])] for part in parts]
    size = t["solder_open"]
    thick = cv2.morphologyEx(solder(lab, board, t).astype(np.uint8), cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
    thick = cv2.morphologyEx(thick, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (size, size)))
    _, _, stats, centres = cv2.connectedComponentsWithStats(thick)
    joints = centres[1:][stats[1:, cv2.CC_STAT_AREA] >= t["pad_area"][0]]
    if not len(joints):
        return found
    used = {
        int(index)
        for part in found
        for x, y in part
        for index in np.flatnonzero(np.hypot(*(joints - (x, y)).T) <= near)
    }
    pairs = []
    for index, part in enumerate(parts):
        if part["kind"] not in LEGGED or found[index]:
            continue
        longest = t["leg_disc"] if part["kind"] == "ceramic" else 2 * reach
        middle = np.array(part["at"], float)
        along = np.array((0.0, 1.0) if part.get("vertical", False) else (1.0, 0.0))
        away = np.hypot(*(joints - middle).T)
        close = np.flatnonzero((away >= near) & (away <= reach))
        for at, first in enumerate(close):
            for second in close[at + 1 :]:
                start, span = joints[first], joints[second] - joints[first]
                length = float(np.hypot(*span))
                if not 2 * near <= length <= longest or abs(float(span[0] * along[1] - span[1] * along[0])) > 0.5 * length:
                    continue
                offset = middle - start
                place = float(offset @ span) / length**2
                aside = abs(float(span[0] * offset[1] - span[1] * offset[0])) / length
                if 1 / 3 <= place <= 2 / 3 and aside <= across:
                    pairs.append((aside + abs(place - 0.5) * length, index, int(first), int(second)))
    for _, index, first, second in sorted(pairs):
        if not found[index] and first not in used and second not in used:
            used.update((first, second))
            found[index] = [(int(round(x)), int(round(y))) for x, y in (joints[first], joints[second])]
    return found


def contacts(lab: np.ndarray, board: np.ndarray, t: dict[str, Any]) -> list[list[list[float]]]:
    """Each plated contact's corners, in order round it: a blob of gold of at
    least contact_area pixels that fills at least contact_fill of the
    smallest rectangle round it (so a round pad, or a letter of a gold
    legend, is not one)."""
    light, green, yellow = (lab[..., i].astype(int) for i in range(3))
    gold = (light >= t["contact_l"]) & board
    gold &= (green >= t["contact_a"][0]) & (green <= t["contact_a"][1])
    gold &= (yellow >= t["contact_b"][0]) & (yellow <= t["contact_b"][1])
    gold = cv2.morphologyEx(gold.astype(np.uint8), cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
    count, labels, stats, _ = cv2.connectedComponentsWithStats(gold)
    found = []
    for index in range(1, count):
        area = stats[index, cv2.CC_STAT_AREA]
        if area < t["contact_area"]:
            continue
        x, y, width, height = stats[index, :4]
        piece = (labels[y : y + height, x : x + width] == index).astype(np.uint8)
        contours, _ = cv2.findContours(piece, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        rect = cv2.minAreaRect(max(contours, key=cv2.contourArea))
        (_, _), (long, short), _ = rect
        if area >= t["contact_fill"] * long * short:
            corners = cv2.boxPoints(rect) + np.array([x, y])
            found.append(np.round(corners, 1).tolist())
    return sorted(found)


def soldered(lab: np.ndarray, board: np.ndarray, region: dict[str, Any], t: dict[str, Any]) -> tuple[list[tuple[int, int]], float]:
    """Every soldered place in a region, and the pads' radius: the pads
    found, the parts' joints and the pads its config adds. The white on
    their rims is shine, not printing (`silk.off_pads`)."""
    found, radius = pads(lab, board, t)
    joints = [joint for part in legs(lab, board, region.get("parts", []), t) for joint in part]
    return [*found, *joints, *((x, y) for x, y in region.get("pads", []))], radius
