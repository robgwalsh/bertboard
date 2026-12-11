"""Finding the printed words: where each is, how big, and which way it reads.

Plotter lettering is monospaced, its capitals a set height H with gaps of
about a third of H between letters and over H between words. A letter is
an ink blob of about that height (taller than wide when it reads across,
wider than tall when it reads up or down); letters are joined into a word
when the next one is close along the way it reads and level with it across.
A letter touching other printing joins its blob and is missed; the words
are proposals, which review confirms.
"""

from dataclasses import dataclass
from typing import Any

import cv2
import numpy as np
from scipy.spatial import cKDTree


@dataclass(frozen=True)
class Letter:
    x: int
    y: int
    width: int
    height: int

    @property
    def middle(self) -> tuple[float, float]:
        return self.x + self.width / 2, self.y + self.height / 2


@dataclass(frozen=True)
class Word:
    """A word's box in the photograph, its capitals' height, and which way
    it reads: across (0), or turned clockwise by 90, 180 or 270 degrees.
    Across and upside down, or the two ways up and down, look alike in a
    box; the reader (OCR, then review) tells them apart."""

    box: tuple[int, int, int, int]
    size: float
    across: bool
    letters: int


def letters(ink_mask: np.ndarray, t: dict[str, Any]) -> list[Letter]:
    """The blobs of ink that could be letters or marks in a word (a dot, a
    hyphen): no longer than the tallest capitals."""
    high = t["text_height"][1]
    count, _, stats, _ = cv2.connectedComponentsWithStats(ink_mask.astype(np.uint8), connectivity=8)
    found = []
    for index in range(1, count):
        x, y, width, height = (int(v) for v in stats[index, :4])
        if max(width, height) <= high:
            found.append(Letter(x, y, width, height))
    return found


def _height(letter: Letter, across: bool) -> int:
    """A letter's extent across its line: its height if the line runs across."""
    return letter.height if across else letter.width


def _span(letter: Letter, across: bool) -> tuple[float, float]:
    """Where a letter reaches across its line: from its top to its bottom if the line runs across."""
    return (letter.y, letter.y + letter.height) if across else (letter.x, letter.x + letter.width)


def _joined(a: Letter, b: Letter, across: bool) -> bool:
    """Whether a and b are neighbours in a word that runs across (or up and
    down): close along the line (a gap under 0.8 of the capitals' height,
    which a space between words is well over, even beside a narrow "1"),
    and the smaller within the larger's reach across it, so small marks
    such as "." and "μ" join the capitals round them."""
    big, small = (a, b) if _height(a, across) >= _height(b, across) else (b, a)
    size = _height(big, across)
    # A capital of a word that reads the other way: as tall across this
    # line as a capital, and much longer along it than across.
    for letter in (a, b):
        along_it = letter.width if across else letter.height
        if _height(letter, across) >= 0.55 * size and along_it > 1.3 * _height(letter, across):
            return False
    low, high = _span(big, across)
    small_low, small_high = _span(small, across)
    slack = 0.25 * size
    if small_low < low - slack or small_high > high + slack:
        return False
    # The gap between their boxes along the line.
    if across:
        gap = max(b.x - (a.x + a.width), a.x - (b.x + b.width))
    else:
        gap = max(b.y - (a.y + a.height), a.y - (b.y + b.height))
    return gap <= 0.8 * size


def words(found: list[Letter], low: float) -> list[Word]:
    """The letters joined into words, those with a letter at least `low`
    pixels long (the rest are specks and stray marks). Each letter joins the words it has a
    neighbour in, reading across or up and down, whichever joins it to more;
    a lone letter reads the way its shape says (taller than wide: across)."""
    parent = list(range(len(found)))

    def root(i: int) -> int:
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    links: dict[bool, list[tuple[int, int]]] = {True: [], False: []}
    if not found:
        return []
    # Only letters near each other can join: within twice the tallest's size.
    reach = 2 * max(max(letter.width, letter.height) for letter in found)
    near = cKDTree(np.array([letter.middle for letter in found])).query_pairs(reach)
    for i, j in sorted(near):
        for across in (True, False):
            if _joined(found[i], found[j], across):
                links[across].append((i, j))
    # A letter reads the way most of its links do.
    votes = np.zeros((len(found), 2), int)
    for across, pairs in links.items():
        for i, j in pairs:
            votes[i, int(across)] += 1
            votes[j, int(across)] += 1
    reads_across = [
        bool(v[1] > v[0]) if v.sum() > 0 else found[i].height >= found[i].width for i, v in enumerate(votes)
    ]
    for across, pairs in links.items():
        for i, j in pairs:
            if reads_across[i] == across and reads_across[j] == across:
                parent[root(i)] = root(j)

    groups: dict[int, list[int]] = {}
    for i in range(len(found)):
        groups.setdefault(root(i), []).append(i)
    result = []
    for members in groups.values():
        if max(max(found[i].width, found[i].height) for i in members) < low:
            continue
        across = reads_across[members[0]]
        xs = [found[i].x for i in members] + [found[i].x + found[i].width for i in members]
        ys = [found[i].y for i in members] + [found[i].y + found[i].height for i in members]
        size = float(max(_height(found[i], across) for i in members))
        box = (min(xs), min(ys), max(xs) - min(xs), max(ys) - min(ys))
        result.append(Word(box, size, across, len(members)))
    result.sort(key=lambda word: (word.box[1], word.box[0]))
    return result
