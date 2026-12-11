"""Solder pads and vias, round neutral blobs of a pad's size, and plated
contacts, gold rectangles such as an edge connector's fingers.

Solder is neutral where the board is green or yellow, at any lightness from
its shaded rim to its highlight; gold is light and yellow.
"""

from typing import Any

import cv2
import numpy as np
from scipy.ndimage import binary_fill_holes


def solder(lab: np.ndarray, board: np.ndarray, t: dict[str, Any]) -> np.ndarray:
    """Every pixel coloured like solder: neutral grey, from its shade to its shine."""
    light, green, yellow = (lab[..., i].astype(int) for i in range(3))
    mask = (light >= t["solder_l"]) & board
    mask &= (green >= t["solder_a"][0]) & (green <= t["solder_a"][1])
    mask &= (yellow >= t["solder_b"][0]) & (yellow <= t["solder_b"][1])
    return mask


def pads(lab: np.ndarray, board: np.ndarray, t: dict[str, Any]) -> tuple[list[tuple[int, int]], float]:
    """The centres of round blobs of solder a pad's size (vias, and the pads
    beside parts), and their median radius, in pixels."""
    solder_mask = cv2.morphologyEx(solder(lab, board, t).astype(np.uint8), cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
    # A via whose hole is open shows as a ring of solder: fill it to a disc.
    solder_mask = binary_fill_holes(solder_mask).astype(np.uint8)
    count, _, stats, centres = cv2.connectedComponentsWithStats(solder_mask)
    found = []
    radii = []
    low, high = t["pad_area"]
    for index in range(1, count):
        width, height, area = stats[index, 2], stats[index, 3], stats[index, 4]
        if not low <= area <= high:
            continue
        span = max(width, height)
        if min(width, height) / span >= t["pad_roundness"] and area / (np.pi * (span / 2) ** 2) >= t["pad_roundness"]:
            x, y = centres[index]
            found.append((int(round(x)), int(round(y))))
            radii.append(float(np.sqrt(area / np.pi)))
    return sorted(found), round(float(np.median(radii)), 1) if radii else 0.0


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
