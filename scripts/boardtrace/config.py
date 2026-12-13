"""A board's config: loaded, checked, and its thresholds merged with the defaults.

The config's shape is described in scripts/boards/README.md; `load` checks
it and names what is wrong, so a new board's mistakes are found before any
tracing.
"""

import json
from pathlib import Path
from typing import Any

# The thresholds a board's config may override under "thresholds", for the
# whole board or for one region.
DEFAULTS: dict[str, Any] = {
    # Copper under soldermask: Lab b above, L above, a below. Yellowness
    # tells copper from bare board (b about 150 against 130) in shade as well
    # as in light, so the lightness floor is low: copper in a part's shadow
    # is still copper.
    "copper_b": 140,
    "copper_l": 70,
    "copper_a": 118,
    # What lies over the board hides it: parts, their legs, solder and ink
    # are not green (Lab a above board_a, which bare board in deep shade
    # still is not), nor is anything within hidden_margin pixels of them
    # seen clearly, nor bare board within hidden_halo pixels, in their
    # shadow. Copper is carried under them from the copper seen
    # round them, at most hidden_reach pixels in; further in it is not
    # guessed at.
    "board_a": 123,
    "hidden_margin": 2,
    "hidden_halo": 6,
    "hidden_reach": 60,
    # A patch of carried copper is kept if at least this share of the board
    # seen right beside it is copper.
    "hidden_bordered": 0.5,
    # Copper wider than this (pixels), wider than any track, is drawn as an
    # area with its own outline; one smaller than min_pour (square pixels)
    # is a speck. A tooth or a nick in its edge narrower than pour_smooth
    # is smoothed away.
    "pour_width": 13,
    "pour_smooth": 7,
    "min_pour": 300,
    # A centreline shorter than this (pixels) is a speck, not a track.
    "min_trace": 12,
    # How far a simplified track or pour outline may stray (pixels).
    "simplify": 3.0,
    "pour_simplify": 2.5,
    # A pour's outline is a drawing office's: legs within pour_snap degrees
    # of 0, 45 or 90 are made so, runs of them within pour_merge pixels of
    # one line become that line, legs meet at corners at most pour_corner
    # pixels from where they were, and a bump or notch at most pour_bump
    # pixels deep in a straight edge is left out.
    "pour_snap": 15,
    "pour_merge": 4,
    "pour_corner": 8,
    "pour_bump": 5,
    # Solder: Lab a and b ranges, and the least L, of its neutral grey; a pad
    # is a blob of it with an area in pad_area and at least this round.
    "solder_a": [121, 136],
    "solder_b": [124, 142],
    "solder_l": 70,
    "pad_area": [110, 1800],
    "pad_roundness": 0.7,
    # A part's legs are soldered at the two blobs of solder it lies
    # between, each from leg_near to leg_reach pixels from its middle, the
    # line through them within leg_across pixels of it. A ceramic disc's
    # holes are closer than a resistor's: its joints are at most leg_disc
    # pixels apart, so it is not given two joints of the parts round it.
    "leg_near": 20,
    "leg_reach": 125,
    "leg_across": 40,
    "leg_disc": 140,
    # The biggest hole in solder that is filled before the printing is kept
    # clear of it, in pixels: where a pad's ring of solder (gold, on a
    # cartridge) would otherwise read as a letter. None by default.
    "solder_hole": 0,
    # Solder narrower than this, in pixels, is not a pad but the ink's own
    # soft edge, or a stroke of a legend printed in gold, which is solder's
    # colour; wider than a stroke, narrower than a pad.
    "solder_open": 8,
    # How far a traced fill of solder's outline may stray (pixels), where a
    # region asks for its solder as shapes (solder).
    "solder_simplify": 1.0,
    # Plated contacts, where a region asks for them (contacts): gold, light
    # and yellow, in rectangles of at least contact_area pixels that fill at
    # least contact_fill of the rectangle round them.
    "contact_l": 200,
    "contact_a": [120, 138],
    "contact_b": [140, 180],
    "contact_area": 5000,
    "contact_fill": 0.85,
    # A board's edge, where a region asks for it (outline): how far in Lab
    # from the background (the box's corners) a pixel must be to be board,
    # and how far the traced edge may stray from the photograph's. Its legs
    # are squared as a pour's are, by its own snap, merge, corner and bump.
    "edge_distance": 12,
    "edge_simplify": 4,
    "edge_snap": 12,
    "edge_merge": 5,
    "edge_corner": 8,
    "edge_bump": 25,
    # Bare metal, where a region asks for it (plating): tinned copper, a
    # neutral grey (Lab a at least metal_a, b at most metal_b, L in metal_l;
    # a board's mask, even at its edge, is greener), none of it within
    # metal_edge pixels of a traced edge (where the board blends with a
    # light background into a line of grey), its specks closed and opened
    # over metal_close pixels, in areas of at least min_metal square
    # pixels, with the ring of board within metal_ring pixels of a hole or
    # screw filled in where the hole is in the metal, simplified to within
    # metal_simplify pixels; legs within metal_snap degrees of 0, 45 or 90
    # are made so, runs of them within metal_merge pixels of one line become
    # that line, and legs meet at corners at most metal_corner pixels from
    # where they were. A bump or notch at most metal_bump pixels deep in a
    # straight edge (printing, or a part's leg, as shiny as the metal) is
    # left out.
    "metal_a": 122,
    "metal_b": 140,
    "metal_l": [40, 245],
    "metal_edge": 6,
    "metal_close": 15,
    "min_metal": 20000,
    "metal_simplify": 2.5,
    "metal_ring": 32,
    "metal_snap": 12,
    "metal_merge": 5,
    "metal_corner": 8,
    "metal_bump": 25,
    # Printing: white, neutral, and at least this light. A track that runs
    # into printing is carried on across it, along its own direction, up to
    # max_bridge pixels, if copper resumes beyond it.
    "print_l": 190,
    "max_bridge": 80,
    # Printing drawn as itself: at least silk_l light, with Lab a and b in
    # these ranges, bluer than solder (b tells them apart; a reaches 128,
    # neutral, where a stroke's middle is pure white); a blob more than silk_stroke pixels
    # from its edge somewhere is a white body, not a stroke of ink, and one
    # under min_silk square pixels is a speck. It is drawn along its strokes'
    # centrelines, simplified to within silk_simplify pixels, less the spurs
    # shorter than silk_spur that thinning leaves. A place the config marks
    # unprinted is left out with unprinted_margin pixels round it, where its
    # metal edges catch the light.
    "silk_l": 170,
    "silk_a": [114, 132],
    "silk_b": [120, 132],
    "silk_stroke": 8,
    "min_silk": 15,
    "silk_simplify": 1.5,
    "silk_spur": 5,
    "unprinted_margin": 6,
    # Nothing within edge_margin pixels of where the board ends (its edge,
    # bare metal, what is not board) is printing but a label: edges catch
    # the light.
    "edge_margin": 0,
    # Printing in shade, for labels only: at least silk_faint_l light and
    # silk_contrast lighter than the board within silk_contrast_reach pixels.
    "silk_faint_l": 140,
    "silk_contrast": 30,
    "silk_contrast_reach": 17,
    # The printing within this many pixels of a fitted label's strokes is
    # the label's, not graphics.
    "label_margin": 3,
    # Graphics: nothing is printed within silk_pad pixels of solder (white
    # there is its shine); a piece shorter than silk_scrap pixels is a
    # scrap. A run within silk_round pixels, on average, of a circle with a
    # radius in silk_radius, turning at least silk_arc degrees, is drawn as
    # that circle's arc; otherwise its legs within silk_snap degrees of 0,
    # 45 or 90 are made so, meeting at corners at most silk_corner pixels
    # from where they were.
    "silk_pad": 4,
    "silk_scrap": 10,
    # A piece of printing within silk_pad pixels of a part's body and under
    # silk_cut pixels long is what the part leaves showing of a symbol
    # printed under it, left out.
    # Pieces of printing within silk_gap pixels of each other are one mark.
    "silk_cut": 45,
    "silk_gap": 12,
    "silk_round": 0.9,
    "silk_radius": [4, 120],
    "silk_arc": 60,
    "silk_snap": 12,
    "silk_corner": 6,
    # Printed words: the least and the most a capital's longer side may be
    # (pixels), from the smallest capitals to the largest; smaller marks
    # (dots, hyphens) join the words they sit in.
    "text_height": [12, 90],
}

# The thresholds that are lengths in pixels, and those that are areas in
# square pixels. The defaults suit the NES-CPU-07's photograph; a config's
# `scale` says how many times bigger its photograph shows the same things
# (boardtrace.start measures it from the solder pads), and these follow it,
# lengths by the scale and areas by its square.
LENGTHS = (
    "pour_width", "leg_near", "leg_reach", "leg_across", "leg_disc", "pour_smooth", "pour_merge", "pour_corner", "pour_bump", "hidden_margin", "hidden_halo", "hidden_reach", "min_trace", "simplify", "pour_simplify", "solder_open", "solder_simplify", "edge_simplify", "edge_merge", "edge_corner", "edge_bump", "metal_edge",
    "metal_close", "metal_simplify", "metal_ring", "metal_merge", "metal_corner", "metal_bump", "max_bridge",
    "silk_stroke", "silk_simplify", "silk_spur", "unprinted_margin", "edge_margin", "silk_contrast_reach",
    "label_margin", "silk_pad", "silk_scrap", "silk_cut", "silk_gap", "silk_radius", "silk_corner", "text_height",
)
AREAS = ("min_pour", "pad_area", "solder_hole", "contact_area", "min_metal", "min_silk")

# Each region field the tracer reads, and what it must be.
_REGION_FIELDS: dict[str, str] = {
    "board": "box",
    "not_board": "boxes",
    "beside": "boxes",
    "mounted": "bool",
    "frame": "boxes",
    "trace": "bool",
    "outline": "bool or box",
    "contacts": "bool",
    "solder": "bool",
    "curved": "bool",
    "plating": "places or boxes",
    "thresholds": "dict",
    "places": "named boxes",
    "marks": "named points",
    "unprinted": "places or boxes",
    "erased": "places or boxes",
    "patches": "places or boxes",
    "holes": "points",
    "screws": "circles",
    "parts": "list",
    "labels": "list",
    "pads": "points",
}


class ConfigError(ValueError):
    """A config that does not say what the tracer needs, with where."""


def _numbers(value: Any, count: int) -> bool:
    return isinstance(value, list) and len(value) == count and all(isinstance(n, (int, float)) for n in value)


def _check(where: str, kind: str, value: Any, places: dict[str, Any]) -> None:
    ok = {
        "box": lambda: _numbers(value, 4),
        "boxes": lambda: isinstance(value, list) and all(_numbers(box, 4) for box in value),
        "bool": lambda: isinstance(value, bool),
        "bool or box": lambda: isinstance(value, bool) or _numbers(value, 4),
        "dict": lambda: isinstance(value, dict),
        "list": lambda: isinstance(value, list),
        "named boxes": lambda: isinstance(value, dict) and all(_numbers(box, 4) for box in value.values()),
        "named points": lambda: isinstance(value, dict) and all(_numbers(p, 2) for p in value.values()),
        "points": lambda: isinstance(value, list) and all(_numbers(p, 2) for p in value),
        "circles": lambda: isinstance(value, list) and all(_numbers(c, 3) for c in value),
        "places or boxes": lambda: isinstance(value, list)
        and all((isinstance(e, str) and e in places) or _numbers(e, 4) for e in value),
    }[kind]()
    if not ok:
        raise ConfigError(f"{where} must be {kind}")


def check(config: dict[str, Any]) -> None:
    """Raises ConfigError naming the first field that is missing or of the wrong shape."""
    for field in ("name", "photo", "regions"):
        if field not in config:
            raise ConfigError(f"the config has no {field}")
    for field in ("url", "sha256", "page", "author", "licence"):
        if not isinstance(config["photo"].get(field), str):
            raise ConfigError(f"photo.{field} must be text")
    photo = config["photo"]
    turn = photo.get("turn", 0)
    if isinstance(turn, bool) or not isinstance(turn, (int, float)) or abs(turn) > 45:
        raise ConfigError("photo.turn must be degrees, at most 45 either way")
    if "square" in photo:
        if "turn" in photo:
            raise ConfigError("photo has both turn and square; square turns it too")
        if not (isinstance(photo["square"], list) and len(photo["square"]) == 4 and all(_numbers(p, 2) for p in photo["square"])):
            raise ConfigError("photo.square must be four points, clockwise from the top left")
        (ax, ay), (bx, by), (cx, cy), (dx, dy) = photo["square"]
        turns = [(bx - ax) * (cy - by) - (by - ay) * (cx - bx), (cx - bx) * (dy - cy) - (cy - by) * (dx - cx),
                 (dx - cx) * (ay - dy) - (dy - cy) * (ax - dx), (ax - dx) * (by - ay) - (ay - dy) * (bx - ax)]
        if min(turns) <= 0 or bx <= ax or cy <= by:
            raise ConfigError("photo.square must be four points, clockwise from the top left")
    aspect = photo.get("aspect", 1)
    if "aspect" in photo and "square" not in photo:
        raise ConfigError("photo.aspect is the shape of photo.square, which is missing")
    if isinstance(aspect, bool) or not isinstance(aspect, (int, float)) or aspect <= 0:
        raise ConfigError("photo.aspect must be a number above 0")
    unknown = set(photo) - {"url", "sha256", "page", "author", "licence", "turn", "square", "aspect"}
    if unknown:
        raise ConfigError(f"photo has fields the tracer does not know: {', '.join(sorted(unknown))}")
    scale = config.get("scale", 1)
    if isinstance(scale, bool) or not isinstance(scale, (int, float)) or scale <= 0:
        raise ConfigError("scale must be a number above 0")
    if not isinstance(config["regions"], dict) or not config["regions"]:
        raise ConfigError("regions must name at least one region")
    for name, region in config["regions"].items():
        if "board" not in region or "places" not in region:
            raise ConfigError(f"regions.{name} needs a board and places")
        for field, value in region.items():
            kind = _REGION_FIELDS.get(field)
            if kind is None:
                raise ConfigError(f"regions.{name}.{field} is not a field the tracer knows")
            _check(f"regions.{name}.{field}", kind, value, region["places"])
        for part in region.get("parts", []):
            legs = part.get("legs")
            if legs is not None and not (isinstance(legs, list) and len(legs) == 2 and all(_numbers(p, 2) for p in legs)):
                raise ConfigError(f"regions.{name}.parts: the legs of the part at {part.get('at')} must be two points")
        for key in region.get("thresholds", {}):
            if key not in DEFAULTS:
                raise ConfigError(f"regions.{name}.thresholds.{key} is not a threshold")
    for key in config.get("thresholds", {}):
        if key not in DEFAULTS:
            raise ConfigError(f"thresholds.{key} is not a threshold")


def labels_path(path: Path) -> Path:
    """Where a config's reviewed labels are kept: BOARD.labels.json beside BOARD.json."""
    return path.with_name(f"{path.stem}.labels.json")


def _check_labels(where: str, labels: Any) -> None:
    if not isinstance(labels, list):
        raise ConfigError(f"{where} must be a list")
    for index, label in enumerate(labels):
        at = f"{where}[{index}]"
        if not isinstance(label, dict) or not isinstance(label.get("text"), str) or not label["text"]:
            raise ConfigError(f"{at} needs a text")
        if not _numbers(label.get("box"), 4):
            raise ConfigError(f"{at}.box must be a box")
        if label.get("angle") not in (0, 90, 180, 270):
            raise ConfigError(f"{at}.angle must be 0, 90, 180 or 270")
        unknown = set(label) - {"text", "box", "angle"}
        if unknown:
            raise ConfigError(f"{at} has fields the tracer does not know: {', '.join(sorted(unknown))}")


def paint_path(path: Path) -> Path:
    """Where a board's paint is kept (boardtrace/paint.py): BOARD.paint.png beside BOARD.json."""
    return path.with_name(f"{path.stem}.paint.png")


def load(path: Path) -> dict[str, Any]:
    """The config at `path`, with the reviewed labels beside it added to
    their regions, checked, and where its paint is kept, if it has any."""
    config = json.loads(path.read_text(encoding="utf-8"))
    beside = labels_path(path)
    if beside.exists():
        for name, entries in json.loads(beside.read_text(encoding="utf-8")).items():
            if name not in config.get("regions", {}):
                raise ConfigError(f"{beside.name} has labels for {name}, which is not a region")
            if "labels" in config["regions"][name]:
                raise ConfigError(f"regions.{name} has labels in both the config and {beside.name}")
            config["regions"][name]["labels"] = entries
    check(config)
    for name, region in config["regions"].items():
        _check_labels(f"regions.{name}.labels", region.get("labels", []))
    config["paint"] = str(paint_path(path)) if paint_path(path).exists() else None
    return config


def _scaled(value: Any, factor: float) -> Any:
    """A threshold times `factor`: a whole number stays whole and at least 1
    (0 stays 0, as it switches a step off), a range is scaled end by end."""
    if isinstance(value, list):
        return [_scaled(entry, factor) for entry in value]
    if isinstance(value, int):
        return max(1, round(value * factor)) if value else 0
    return round(value * factor, 2)


def scaled(scale: float) -> dict[str, Any]:
    """The default thresholds for a photograph that shows everything `scale`
    times as big as the one they were tuned on."""
    sized = dict(DEFAULTS)
    if scale != 1:
        for key in LENGTHS:
            sized[key] = _scaled(DEFAULTS[key], scale)
        for key in AREAS:
            sized[key] = _scaled(DEFAULTS[key], scale * scale)
    return sized


def thresholds(config: dict[str, Any], region: dict[str, Any]) -> dict[str, Any]:
    """The thresholds for `region`: the defaults at the config's `scale`,
    then the board's, then the region's own."""
    return scaled(config.get("scale", 1)) | config.get("thresholds", {}) | region.get("thresholds", {})
