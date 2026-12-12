"""Starting a new board's config from its photograph (scripts/start-board.sh).

    python start-board.py BOARD PAGE CONFIG.json WORK [--url URL --author NAME --licence TEXT]
    python start-board.py measure CONFIG.json PHOTO

PAGE is the photograph's page. For a file on Wikimedia Commons that is all
it needs: the file's address, author and licence are read from Commons. For
any other page, give them with --url, --author and --licence. The
photograph is fetched into WORK under its SHA-256, as the other tools keep
it, and measured:

    turn        how far off square the board lies, where that is over half a degree
    board       the box round the board, found against the plain background
    outline     that box with a margin, to trace the board's edge in
    scale       how big the photograph shows things: its solder pads' radius
                over the radius the default thresholds were tuned at
    thresholds  the colours of its copper, solder and printing

and CONFIG.json is written with them: one region, `main`, traced, with its
edge. They are a start, to be checked with scripts/trace-board.sh BOARD
--debug and corrected by eye; see scripts/boards/README.md for the rest.

`measure` prints the same measurements for a board that has a config, from
its photograph set square as the config says, and writes nothing.
"""

import hashlib
import json
import re
import sys
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

import cv2
import numpy as np
from scipy.ndimage import binary_fill_holes

from . import config as configs
from .masks import edge, inside
from .photo import photograph, turned

AGENT = "trace-board/1"
# Soldermask is green: Lab a below this. What is not (solder, ink, gold, parts) is above.
GREEN = 120
# The radius `bright_colours` measures for the solder pads of the NES-CPU-07's
# photograph, on which the default thresholds were tuned: a scale of 1.
REFERENCE_PAD = 12.4


def fetch(url: str) -> bytes:
    request = urllib.request.Request(url, headers={"User-Agent": AGENT})
    with urllib.request.urlopen(request, timeout=120) as response:
        return response.read()


def commons(page: str) -> dict[str, str] | None:
    """The address, author and licence of a Wikimedia Commons file, from its
    page's address; None if `page` is not one."""
    match = re.match(r"https://commons\.wikimedia\.org/wiki/(File:[^?#]+)", page)
    if match is None:
        return None
    query = urllib.parse.urlencode({
        "action": "query", "format": "json", "prop": "imageinfo", "iiprop": "url|extmetadata",
        "titles": urllib.parse.unquote(match.group(1)),
    })
    pages = json.loads(fetch(f"https://commons.wikimedia.org/w/api.php?{query}"))["query"]["pages"]
    info = next(iter(pages.values())).get("imageinfo")
    if not info:
        return None
    meta = info[0]["extmetadata"]
    text = lambda field: re.sub(r"<[^>]+>", "", meta.get(field, {}).get("value", "")).strip()
    return {"url": info[0]["url"].split("?")[0], "author": text("Artist"), "licence": text("LicenseShortName").lower()}


def skew(lab: np.ndarray, t: dict[str, Any]) -> float:
    """How many degrees clockwise the photograph must be turned to set the
    board square, between -45 and 45: the direction most of its edge's
    length runs in, to the nearest quarter turn, so a connector or a
    bracket standing out from it does not tilt the answer."""
    outline = edge(lab, {"board": [0, 0, lab.shape[1], lab.shape[0]]}, t)
    if len(outline) < 3:
        return 0.0
    legs = np.roll(outline, -1, axis=0) - outline
    lengths = np.hypot(legs[:, 0], legs[:, 1])
    # Each leg's direction, as its tilt from the nearest of across and down.
    tilts = (np.degrees(np.arctan2(legs[:, 1], legs[:, 0])) + 45) % 90 - 45
    counts, edges = np.histogram(tilts, bins=90, range=(-45, 45), weights=lengths)
    peak = (edges[np.argmax(counts)] + edges[np.argmax(counts) + 1]) / 2
    near = np.abs(tilts - peak) <= 1.5
    return round(float(-np.average(tilts[near], weights=lengths[near])), 1)


def find_board(lab: np.ndarray, t: dict[str, Any]) -> tuple[list[int], np.ndarray]:
    """The box round the board, photographed on a plain background, and where the board is."""
    outline = edge(lab, {"board": [0, 0, lab.shape[1], lab.shape[0]]}, t)
    if len(outline) < 3:
        return [0, 0, lab.shape[1], lab.shape[0]], np.ones(lab.shape[:2], bool)
    x, y, width, height = cv2.boundingRect(outline.astype(np.int32))
    return [int(x), int(y), int(width), int(height)], inside(lab.shape, outline)


def outline_box(box: list[int], shape: tuple[int, ...]) -> list[int]:
    """The box a board's edge is traced in: its own box with a margin, so
    that the box's corners, whose colour is taken for the background's, are
    off the board."""
    x, y, width, height = box
    margin = max(8, width // 50)
    left, top = max(x - margin, 0), max(y - margin, 0)
    return [left, top, min(x + width + margin, shape[1]) - left, min(y + height + margin, shape[0]) - top]


def _spread(values: np.ndarray) -> tuple[float, float]:
    """A robust middle and spread: the median, and the deviation the median one from it implies."""
    middle = float(np.median(values))
    return middle, 1.4826 * float(np.median(np.abs(values - middle))) + 0.5


def copper_colours(lab: np.ndarray, board: np.ndarray) -> dict[str, int]:
    """Thresholds that tell copper under soldermask from bare board: the
    board's green pixels fall into two groups by colour, and the yellower is
    copper. The channel (a or b) that tells the two apart better is cut
    between them, nearer the tighter group; the other, and the lightness,
    only leave out what almost no copper is (shade darkens copper too)."""
    pixels = lab[board]
    pixels = pixels[:: max(1, len(pixels) // 400_000)].astype(float)
    pixels = pixels[pixels[:, 1] < GREEN]
    if len(pixels) < 100:
        return {}
    chroma = pixels[:, 1:]
    low, high = np.percentile(chroma[:, 1], [15, 85])
    centres = np.array([chroma[chroma[:, 1] <= low].mean(0), chroma[chroma[:, 1] >= high].mean(0)])
    for _ in range(30):
        nearer = ((chroma[:, None, :] - centres[None]) ** 2).sum(2).argmin(1)
        if not (nearer == 0).any() or not (nearer == 1).any():
            return {}
        centres = np.array([chroma[nearer == group].mean(0) for group in (0, 1)])
    copper = nearer == int(centres[1, 1] > centres[0, 1])
    cuts = {}
    for key, channel, sign in (("copper_b", 2, 1), ("copper_a", 1, -1)):
        (mc, sc), (mb, sb) = _spread(pixels[copper, channel]), _spread(pixels[~copper, channel])
        loose = float(np.percentile(pixels[copper, channel], 1 if sign > 0 else 99))
        cuts[key] = (sign * (mc - mb) / (sc + sb), (mc * sb + mb * sc) / (sc + sb), loose)
    strong = max(cuts, key=lambda key: cuts[key][0])
    return {
        **{key: round(between if key == strong else loose) for key, (_, between, loose) in cuts.items()},
        "copper_l": round(float(np.percentile(pixels[copper, 0], 1))),
    }


def _bright_floor(light: np.ndarray) -> float:
    """The lightness above which a board's pixels are its bright things
    (solder, printing) and not its soldermask, however light the copper
    under that is: Otsu's cut of the lighter two fifths of the board, which
    hold the lightest soldermask and everything bright."""
    upper = light[light > np.percentile(light, 60)]
    cut, _ = cv2.threshold(upper.reshape(-1, 1), 0, 255, cv2.THRESH_BINARY | cv2.THRESH_OTSU)
    return max(120.0, float(cut))


def _blobs(bright: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """A mask's blobs, a blob with a hole taken whole: each pixel's blob,
    the blobs' statistics, each blob's greatest depth, and each pixel's depth."""
    bright = cv2.morphologyEx(bright.astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    # A pad whose hole is open shows as a ring: it is measured as the disc.
    filled = binary_fill_holes(bright).astype(np.uint8)
    count, labels, stats, _ = cv2.connectedComponentsWithStats(filled, connectivity=8)
    depth = cv2.distanceTransform(bright, cv2.DIST_L2, 5)
    thick = np.zeros(count)
    np.maximum.at(thick, labels.ravel(), depth.ravel())
    return labels, stats, thick, depth


def bright_colours(lab: np.ndarray, board: np.ndarray) -> tuple[dict[str, Any], float]:
    """Thresholds for solder and for the printing, and the solder pads'
    median radius in pixels (0 if none is found). Both are light and not
    green; they are told apart by shape: a pad is a round blob, the
    printing is strokes much thinner than a pad and several times as long
    as they are thick. Pads are looked for among everything lighter than
    most of the board, as solder runs from shine to shade; the printing
    only above the lightest soldermask (`_bright_floor`), since copper
    under soldermask can be light enough to pass for the rest."""
    light, green = lab[..., 0], lab[..., 1]
    plain = (green >= GREEN - 8) & board
    found: dict[str, Any] = {}

    def ranges(labels: np.ndarray, which: np.ndarray, core: np.ndarray, prefix: str) -> None:
        pixels = lab[which[labels] & core].astype(int)
        for key, channel in (("a", 1), ("b", 2)):
            low, high = np.percentile(pixels[:, channel], [3, 97])
            found[f"{prefix}_{key}"] = [int(low) - 3, int(high) + 3]

    labels, stats, thick, depth = _blobs((light > max(120.0, float(np.percentile(light[board], 60)))) & plain)
    width, height, area = stats[:, cv2.CC_STAT_WIDTH], stats[:, cv2.CC_STAT_HEIGHT], stats[:, cv2.CC_STAT_AREA]
    span = np.maximum(width, height)
    round_ = (np.minimum(width, height) / span >= 0.7) & (area / (np.pi * (span / 2) ** 2) >= 0.7) & (area >= 60)
    round_[0] = False
    if not round_.any():
        return {}, 0.0
    radius = float(np.median(np.sqrt(area[round_] / np.pi)))
    pads = round_ & (np.abs(np.sqrt(area / np.pi) - radius) < 0.5 * radius)
    # Colours are taken from the middle of each blob: its rim is blended with the board round it.
    # Solder's colour only: its lightness runs from shine to shade, as the default has it.
    ranges(labels, pads, (depth > 0) & (depth >= 0.5 * thick[labels]), "solder")

    floor = _bright_floor(light[board])
    labels, stats, thick, depth = _blobs((light > floor) & plain)
    width, height, area = stats[:, cv2.CC_STAT_WIDTH], stats[:, cv2.CC_STAT_HEIGHT], stats[:, cv2.CC_STAT_AREA]
    strokes = (thick < 0.35 * radius) & (np.maximum(width, height) > 6 * thick) & (area >= 4 * thick * thick)
    strokes[0] = False
    if strokes.any():
        ranges(labels, strokes, (depth > 0) & (depth >= 0.5 * thick[labels]), "silk")
        # A stroke's rim is blended with the board, so the floor itself is where its ink begins.
        found["silk_l"] = round(floor)
        found["print_l"] = found["silk_l"] + 5
    return found, radius


def measure(image: np.ndarray, square: bool = True) -> dict[str, Any]:
    """What a new board's config starts with, measured from its photograph
    (BGR): the turn that sets it square (none if `square` is false: the
    photograph is square already), its box, its scale and its colours."""
    t = configs.DEFAULTS
    turn = skew(cv2.cvtColor(image, cv2.COLOR_BGR2LAB), t) if square else 0.0
    if abs(turn) < 0.5:
        turn = 0.0
    lab = cv2.cvtColor(turned(image, turn), cv2.COLOR_BGR2LAB)
    box, board = find_board(lab, t)
    bright, radius = bright_colours(lab, board)
    scale = round(radius / REFERENCE_PAD, 2) if radius else 1.0
    return {"turn": turn, "board": box, "outline": outline_box(box, lab.shape), "scale": scale,
            "thresholds": copper_colours(lab, board) | bright}


def config_for(name: str, photo: dict[str, Any], measured: dict[str, Any]) -> dict[str, Any]:
    """A new board's config: its photograph, and one traced region with its edge."""
    if measured["turn"]:
        photo = photo | {"turn": measured["turn"]}
    return {
        "name": name,
        "photo": photo,
        "scale": measured["scale"],
        "thresholds": measured["thresholds"],
        "regions": {
            "main": {"board": measured["board"], "outline": measured["outline"], "trace": True,
                     "places": {"board": measured["board"]}},
        },
    }


def written(config: dict[str, Any]) -> str:
    """The config as the others are written: a field to a line, boxes and ranges on one."""
    text = json.dumps(config, indent=2)
    return re.sub(r"\[\s+([^\[\]{}]*?)\s+\]", lambda m: "[" + re.sub(r"\s+", " ", m.group(1)) + "]", text) + "\n"


def remeasure(config_path: Path, photo_path: Path) -> None:
    """Prints what `measure` finds in an existing config's photograph, set
    square as the config says: to start it again after squaring it by hand
    (photo.square), or to see what the tools would suggest now."""
    try:
        config = configs.load(config_path)
    except configs.ConfigError as error:
        sys.exit(f"start-board: {config_path}: {error}")
    image = photograph(config, photo_path)
    if image is None:
        sys.exit(f"start-board: cannot read {photo_path}")
    measured = measure(image, square=False)
    del measured["turn"]
    print(written(measured), end="")


def main(argv: list[str]) -> None:
    if len(argv) == 4 and argv[1] == "measure":
        remeasure(Path(argv[2]), Path(argv[3]))
        return
    options = dict(zip(argv[5::2], argv[6::2]))
    if len(argv) < 5 or len(argv) % 2 == 0 or set(options) - {"--url", "--author", "--licence"}:
        sys.exit("usage: start-board.py BOARD PAGE CONFIG.json WORK [--url URL --author NAME --licence TEXT]")
    name, page, out, work = argv[1], argv[2], Path(argv[3]), Path(argv[4])
    if out.exists():
        sys.exit(f"start-board: {out} is already there; it is not overwritten")
    facts = commons(page) or {}
    facts |= {key.lstrip("-"): value for key, value in options.items()}
    missing = [field for field in ("url", "author", "licence") if not facts.get(field)]
    if missing:
        sys.exit(f"start-board: {page} is not a Wikimedia Commons file; give --{' --'.join(missing)}")
    data = fetch(facts["url"])
    image = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR)
    if image is None:
        sys.exit(f"start-board: {facts['url']} is not a picture")
    digest = hashlib.sha256(data).hexdigest()
    work.mkdir(parents=True, exist_ok=True)
    (work / f"{digest}.jpg").write_bytes(data)
    photo = {"url": facts["url"], "sha256": digest, "page": page, "author": facts["author"], "licence": facts["licence"]}
    config = config_for(name, photo, measure(image))
    configs.check(config)
    out.write_text(written(config), encoding="utf-8", newline="\n")
    print(f"start-board: wrote {out}: by {photo['author']} ({photo['licence']}), board {config['regions']['main']['board']},"
          f" scale {config['scale']}, turned {config['photo'].get('turn', 0)}")
    print(f"start-board: credit the photograph in CREDITS.md, then check it with scripts/trace-board.sh {name} --debug")
