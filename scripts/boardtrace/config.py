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
    # Copper wider than this (pixels), wider than any track, is drawn as an
    # area with its own outline; one smaller than min_pour (square pixels)
    # is a speck.
    "pour_width": 13,
    "min_pour": 300,
    # A centreline shorter than this (pixels) is a speck, not a track.
    "min_trace": 12,
    # How far a simplified track or pour outline may stray (pixels).
    "simplify": 3.0,
    "pour_simplify": 2.5,
    # Solder: Lab a and b ranges, and the least L, of its neutral grey; a pad
    # is a blob of it with an area in pad_area and at least this round.
    "solder_a": [121, 136],
    "solder_b": [124, 142],
    "solder_l": 70,
    "pad_area": [110, 1800],
    "pad_roundness": 0.7,
    # The biggest hole in solder that is filled before the printing is kept
    # clear of it, in pixels: where a pad's ring of solder (gold, on a
    # cartridge) would otherwise read as a letter. None by default.
    "solder_hole": 0,
    # Solder narrower than this, in pixels, is not a pad but the ink's own
    # soft edge, or a stroke of a legend printed in gold, which is solder's
    # colour; wider than a stroke, narrower than a pad.
    "solder_open": 8,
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
    # and how far the traced edge may stray from the photograph's.
    "edge_distance": 12,
    "edge_simplify": 4,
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

# Each region field the tracer reads, and what it must be.
_REGION_FIELDS: dict[str, str] = {
    "board": "box",
    "not_board": "boxes",
    "trace": "bool",
    "outline": "bool or box",
    "contacts": "bool",
    "plating": "places or boxes",
    "thresholds": "dict",
    "places": "named boxes",
    "marks": "named points",
    "unprinted": "places or boxes",
    "erased": "places or boxes",
    "holes": "points",
    "screws": "circles",
    "parts": "list",
    "labels": "list",
    "pads": "points",
    "blobs": "list",
    "gaps": "list",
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


def load(path: Path) -> dict[str, Any]:
    """The config at `path`, with the reviewed labels beside it added to
    their regions, checked."""
    config = json.loads(path.read_text(encoding="utf-8"))
    labels = labels_path(path)
    if labels.exists():
        for name, region_labels in json.loads(labels.read_text(encoding="utf-8")).items():
            if name not in config.get("regions", {}):
                raise ConfigError(f"{labels.name} has labels for {name}, which is not a region")
            if "labels" in config["regions"][name]:
                raise ConfigError(f"regions.{name} has labels in both the config and {labels.name}")
            config["regions"][name]["labels"] = region_labels
    check(config)
    for name, region in config["regions"].items():
        _check_labels(f"regions.{name}.labels", region.get("labels", []))
    return config


def thresholds(config: dict[str, Any], region: dict[str, Any]) -> dict[str, Any]:
    """The thresholds for `region`: the defaults, then the board's, then the region's own."""
    return DEFAULTS | config.get("thresholds", {}) | region.get("thresholds", {})
