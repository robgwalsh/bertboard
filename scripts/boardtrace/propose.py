"""Proposing a board's labels, and accepting them once reviewed (scripts/label-board.sh).

    python label-board.py propose CONFIG PHOTO WORK
    python label-board.py accept CONFIG WORK

`propose` finds every printed word in each traced region (boardtrace.words),
reads it with OCR both ways it could read, keeps the surer, and writes
WORK/labels.draft.json, one entry a word, with contact sheets
(WORK/labels-N.png) that set each word's crop, turned upright, beside the
text proposed, drawn in our font. Review the sheets and edit the draft: fix
a text, set "drop": true on what is not a label (or what the drawing must
not print), add what was missed with its box and angle. `accept` writes the reviewed labels to
scripts/boards/BOARD.labels.json, which the config's loader adds to each
region; the trace fits them to the printing.
"""

import json
import sys
from pathlib import Path
from typing import Any

import cv2
import numpy as np

from . import config as configs
from . import font, ocr
from .masks import ink, region_board
from .pads import solder
from .photo import photograph
from .silk import off_solder
from .words import letters, words

# Contact sheets: rows a sheet, and each row's height in pixels.
ROWS = 30
ROW = 56
# How sure the reader must be of a word for it to be proposed and not set aside.
UNSURE = 0.5


def _crop(image: np.ndarray, box: tuple[int, int, int, int], size: float) -> np.ndarray:
    pad = int(round(0.35 * size))
    x, y, width, height = box
    return image[max(y - pad, 0) : y + height + pad, max(x - pad, 0) : x + width + pad]


def propose(config: dict[str, Any], image: np.ndarray) -> list[dict[str, Any]]:
    lab = cv2.cvtColor(image, cv2.COLOR_BGR2LAB)
    draft = []
    for name, region in config["regions"].items():
        if not region.get("trace", False):
            continue
        t = configs.thresholds(config, region)
        board, _, _ = region_board(lab, region, t)
        # Solder shines like ink, and a pad's rim reads as a letter: left out.
        mask = off_solder(ink(lab, board, region, t, faint=True), solder(lab, board, t), t["silk_pad"], t["solder_open"], t["solder_hole"])
        for word in words(letters(mask, t), t["text_height"][0]):
            crop = _crop(image, word.box, word.size)
            readings = [
                (*ocr.read(ocr.upright(crop, angle), word.size), angle)
                for angle in ((0, 180) if word.across else (90, 270))
            ]
            text, confidence, angle = max(readings, key=lambda reading: reading[1])
            entry: dict[str, Any] = {
                "region": name,
                "text": text,
                "box": list(word.box),
                "angle": angle,
                "confidence": round(confidence, 3),
            }
            # What the reader is unsure of and our font cannot draw is
            # likely not printing at all (a glint on solder, a part's edge):
            # set aside, on sheets of its own, for review to bring back.
            if confidence < UNSURE or not text or not all(font.can_draw(c) for c in text):
                entry["drop"] = True
            draft.append(entry)
    return draft


def sheets(image: np.ndarray, draft: list[dict[str, Any]], chosen: list[dict[str, Any]]) -> list[np.ndarray]:
    """Contact sheets of the chosen entries, least sure first: each row the
    entry's number in the draft, its crop turned upright, and its text drawn
    in our font (red where the font has no glyph for a character)."""
    keep = {id(entry) for entry in chosen}
    order = sorted((i for i in range(len(draft)) if id(draft[i]) in keep), key=lambda i: draft[i]["confidence"])
    pages = []
    for start in range(0, len(order), ROWS):
        page = np.full((ROWS * ROW, 1400, 3), 30, np.uint8)
        for row, index in enumerate(order[start : start + ROWS]):
            entry = draft[index]
            top = row * ROW
            size = entry["box"][3] if entry["angle"] in (0, 180) else entry["box"][2]
            crop = ocr.upright(_crop(image, tuple(entry["box"]), size), entry["angle"])
            scale = (ROW - 8) / crop.shape[0]
            crop = cv2.resize(crop, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
            crop = crop[:, : 640]
            page[top + 4 : top + 4 + crop.shape[0], 90 : 90 + crop.shape[1]] = crop
            cv2.putText(page, str(index), (6, top + 36), cv2.FONT_HERSHEY_SIMPLEX, 0.8, (200, 200, 200), 2)
            known = all(font.can_draw(character) for character in entry["text"])
            colour = (235, 240, 235) if known else (80, 80, 255)
            height = 30
            middle = (750 + font.text_width(entry["text"], font.font()["advance"]) * height / 2, top + ROW / 2)
            for line in font.text_lines(entry["text"], middle, height, 0):
                points = np.round(np.array(line) * 4).astype(np.int32).reshape(-1, 1, 2)
                cv2.polylines(page, [points], False, colour, 3 * 4 // 2, cv2.LINE_AA, shift=2)
            cv2.putText(page, f"{entry['confidence']:.2f}", (1300, top + 36), cv2.FONT_HERSHEY_SIMPLEX, 0.6,
                        (160, 160, 160), 1)
        pages.append(page)
    return pages


def accepted(draft: list[dict[str, Any]]) -> dict[str, list[dict[str, Any]]]:
    """The reviewed draft as each region's labels: what is not dropped, in
    reading order, with only the facts the trace needs."""
    regions: dict[str, list[dict[str, Any]]] = {}
    for entry in sorted(draft, key=lambda e: (e["region"], e["box"][1], e["box"][0])):
        if entry.get("drop", False) or not entry["text"]:
            continue
        label = {"text": entry["text"], "box": entry["box"], "angle": entry["angle"]}
        regions.setdefault(entry["region"], []).append(label)
    return regions


def labels_json(regions: dict[str, list[dict[str, Any]]]) -> str:
    """The labels file: each region's labels one to a line, so a change shows as its lines."""
    parts = []
    for name, labels in regions.items():
        rows = ",\n".join(f"    {json.dumps(label, ensure_ascii=False)}" for label in labels)
        parts.append(f"  {json.dumps(name)}: [\n{rows}\n  ]")
    return "{\n" + ",\n".join(parts) + "\n}\n"


def main(argv: list[str]) -> None:
    command = argv[1] if len(argv) > 1 else ""
    if command == "propose" and len(argv) == 5:
        config = configs.load(Path(argv[2]))
        image = photograph(config, argv[3])
        if image is None:
            sys.exit(f"label-board: cannot read {argv[3]}")
        work = Path(argv[4])
        work.mkdir(parents=True, exist_ok=True)
        draft = propose(config, image)
        (work / "labels.draft.json").write_text(
            "[\n" + ",\n".join(f"  {json.dumps(entry, ensure_ascii=False)}" for entry in draft) + "\n]\n",
            encoding="utf-8",
        )
        for old in [*work.glob("labels-*.png"), *work.glob("dropped-*.png")]:
            old.unlink()
        for kind, entries in (("labels", False), ("dropped", True)):
            chosen = [entry for entry in draft if entry.get("drop", False) == entries]
            for number, page in enumerate(sheets(image, draft, chosen), 1):
                cv2.imwrite(str(work / f"{kind}-{number}.png"), page)
        dropped = sum(1 for entry in draft if entry.get("drop", False))
        print(f"label-board: {len(draft) - dropped} words proposed, {dropped} set aside")
    elif command == "accept" and len(argv) == 4:
        config_path = Path(argv[2])
        draft = json.loads((Path(argv[3]) / "labels.draft.json").read_text(encoding="utf-8"))
        regions = accepted(draft)
        out = configs.labels_path(config_path)
        out.write_text(labels_json(regions), encoding="utf-8", newline="\n")
        configs.load(config_path)
        print(f"label-board: {sum(len(v) for v in regions.values())} labels written to {out}")
    else:
        sys.exit("usage: label-board.py propose CONFIG PHOTO WORK | accept CONFIG WORK")
