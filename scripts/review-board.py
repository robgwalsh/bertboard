"""Compares the Hardware panel's drawing of a board with its photograph.

Run by scripts/review-board.sh, which traces the board, snapshots the
drawing and fetches the photograph and the libraries first:

    python review-board.py CONFIG PHOTO SNAPSHOT.json STYLES.css OUT_DIR SCORES.json [--accept]

The photograph is scaled into the drawing's frame by the drawing's own
scale (from the snapshot written by web/src/views/board-snapshot.test.ts),
so the two can be laid over each other. Writes in OUT_DIR:

    side.png       the scaled photograph over the drawing
    blend.png      the two at half strength each, one over the other
    copper.png     the copper compared: white where both have it, red where
                   only the photograph does (missing), cyan where only the
                   drawing does (extra)
    printing.png   the white printing compared, in the same colours
    tiles/*.png    the worst tiles, photograph, drawing and copper side by side
    report.md      the scores, and the tiles from worst to best
    history.jsonl  one line of scores for each review, to see a change help

SCORES.json (scripts/boards/scores.json) keeps each board's accepted F1
scores (boardtrace.scores): a review that scores lower fails, after writing
everything. With --accept the scores of this review become the accepted
ones: for a new board, for a better score, or for a fall that was looked at
and is right (a measure made stricter, say).
"""

import json
import os
import shutil
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import cv2
import numpy as np

# Pixels per drawing unit: about the photograph's own, so a close look shows what a zoomed-in reader sees.
SCALE = 4
# How far, in the drawing's units, copper may sit from where the other has it.
TOLERANCE = 0.5
# The board is scored in this many tiles across and down.
TILES = (8, 4)
WORST_TILES = 6

# The tracer is loaded from beside this script, and leaves no compiled copy there.
sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))

from boardtrace import config as configs  # noqa: E402
from boardtrace import masks, paint  # noqa: E402
from boardtrace.pads import solder, soldered  # noqa: E402
from boardtrace.photo import photograph  # noqa: E402
from boardtrace.scores import judge  # noqa: E402
from boardtrace.silk import off_pads, off_parts, off_solder  # noqa: E402


def browser() -> str:
    """Chrome, to render the drawing with: $BROWSER, or the one installed in the usual place."""
    candidates = [
        os.environ.get("BROWSER", ""),
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        shutil.which("chromium") or "",
        shutil.which("google-chrome") or "",
    ]
    for candidate in candidates:
        if candidate and Path(candidate).exists():
            return candidate
    sys.exit("review-board: Chrome was not found; set BROWSER to it")


def render(svg: str, view: tuple[float, float, float, float], css: str, extra_css: str, width: int, height: int,
           work: Path) -> np.ndarray:
    """The drawing's SVG rendered by a headless browser at SCALE pixels a unit, in WORK, which it
    keeps: the browser holds its profile open for a while after it exits."""
    x, y, w, h = view
    html = f"""<!doctype html><html><head><style>{css}
html,body{{margin:0;padding:0;background:#000;overflow:hidden}}{extra_css}</style></head><body>
<svg xmlns="http://www.w3.org/2000/svg" class="xray__svg xray__svg--board" viewBox="{x} {y} {w} {h}"
 style="display:block;width:{width}px;height:{height}px">{svg}</svg></body></html>"""
    work.mkdir(parents=True, exist_ok=True)
    page = work / "drawing.html"
    page.write_text(html, encoding="utf-8")
    shot = work / "drawing.png"
    shot.unlink(missing_ok=True)
    subprocess.run(
        # Started by an administrator, Chrome would otherwise start itself again without those rights and
        # exit, leaving a browser that this neither waits for nor stops.
        [browser(), "--headless=new", "--do-not-de-elevate", "--disable-gpu", "--hide-scrollbars", f"--user-data-dir={work / 'profile'}",
         "--force-device-scale-factor=1", f"--window-size={width},{height}", f"--screenshot={shot}", page.as_uri()],
        capture_output=True, timeout=120, check=False,
    )
    for _ in range(40):
        if shot.exists():
            break
        time.sleep(0.25)
    image = cv2.imread(str(shot))
    if image is None:
        sys.exit("review-board: the browser rendered nothing")
    return cv2.resize(image, (width, height)) if image.shape[:2] != (height, width) else image


def photo_map(snapshot: dict[str, Any], points: np.ndarray, shape: tuple[int, int]) -> tuple[np.ndarray, np.ndarray]:
    """Where in the photograph each of the drawing's pixels comes from: the
    drawing is the photograph scaled by one factor, so this is that scaling
    undone."""
    scale = snapshot["scale"]
    ox, oy = snapshot["origin"]
    mx = ((points[:, 0] - ox) / scale).astype(np.float32).reshape(shape)
    my = ((points[:, 1] - oy) / scale).astype(np.float32).reshape(shape)
    return mx, my


def inside(gx: np.ndarray, gy: np.ndarray, box: dict[str, float]) -> np.ndarray:
    return (gx >= box["x"]) & (gx <= box["x"] + box["width"]) & (gy >= box["y"]) & (gy <= box["y"] + box["height"])


def scores(photo: np.ndarray, drawn: np.ndarray, where: np.ndarray, tolerance: np.ndarray) -> dict[str, float]:
    """Recall, precision and their harmonic mean (F1) of the drawn copper against the photographed."""
    photo, drawn = photo & where, drawn & where
    near_drawn = cv2.dilate(drawn.astype(np.uint8), tolerance).astype(bool)
    near_photo = cv2.dilate(photo.astype(np.uint8), tolerance).astype(bool)
    recall = (photo & near_drawn).sum() / max(photo.sum(), 1)
    precision = (drawn & near_photo).sum() / max(drawn.sum(), 1)
    f1 = 2 * recall * precision / max(recall + precision, 1e-9)
    # With no tolerance: the share of the copper either has that both have.
    iou = (photo & drawn).sum() / max((photo | drawn).sum(), 1)
    return {"recall": round(float(recall), 3), "precision": round(float(precision), 3), "f1": round(float(f1), 3),
            "iou": round(float(iou), 3)}


def squareness(mask: np.ndarray, where: np.ndarray) -> float:
    """The share of a mask's edge, in `where`, that runs within 6 degrees of
    level, upright or 45 degrees, as a board's copper is laid out: 0.27 for
    edges that run every way, towards 1 for a drawing office's. Ragged
    copper scores low however well it covers the photograph's."""
    soft = cv2.GaussianBlur(mask.astype(np.float32), (0, 0), 2)
    across, down = cv2.Sobel(soft, cv2.CV_32F, 1, 0), cv2.Sobel(soft, cv2.CV_32F, 0, 1)
    edge = (np.hypot(across, down) > 1) & where
    off = np.degrees(np.arctan2(down[edge], across[edge])) % 45
    return round(float((np.minimum(off, 45 - off) <= 6).mean()), 3) if edge.any() else 0.0


def main() -> None:
    try:
        config = configs.load(Path(sys.argv[1]))
    except configs.ConfigError as error:
        sys.exit(f"review-board: {sys.argv[1]}: {error}")
    image = photograph(config, sys.argv[2])
    if image is None:
        sys.exit(f"review-board: cannot read {sys.argv[2]}")
    try:
        paint.attach(config, image.shape)
    except paint.PaintError as error:
        sys.exit(f"review-board: {error}")
    snapshot = json.loads(Path(sys.argv[3]).read_text(encoding="utf-8"))
    css = Path(sys.argv[4]).read_text(encoding="utf-8")
    out = Path(sys.argv[5])
    (out / "tiles").mkdir(parents=True, exist_ok=True)
    for old in (out / "tiles").glob("*.png"):
        old.unlink()

    view = tuple(snapshot["view"])
    vx, vy, vw, vh = view
    width, height = int(vw * SCALE), int(vh * SCALE)
    # Each pixel stands for the drawing at its centre, as the browser draws it.
    gx, gy = np.meshgrid((np.arange(width) + 0.5) / SCALE + vx, (np.arange(height) + 0.5) / SCALE + vy)
    points = np.stack([gx.ravel(), gy.ravel()], 1)
    mx, my = photo_map(snapshot, points, (height, width))
    pcb = snapshot["board"]
    # The board is scored but for what the drawing covers with its own boxes.
    scored_region = inside(gx, gy, pcb)
    for box in snapshot["exclude"]:
        scored_region &= ~inside(gx, gy, box)
    regions = {"main": scored_region}

    # The photograph, and its copper as the tracer finds it, in the drawing's frame.
    lab = cv2.cvtColor(image, cv2.COLOR_BGR2LAB)
    main_region = config["regions"][snapshot["region"]]
    t = configs.thresholds(config, main_region)
    board, _, _ = masks.region_board(lab, main_region, t)
    # Measured against every copper-coloured pixel, not the tracer's cleaned
    # mask, so that what the tracer's own steps lose counts against it.
    copper = masks.copper_raw(lab, board, t)
    # What the board's owner painted is what the photograph shows there.
    kept = main_region.get("paint")
    if kept is not None:
        copper = (copper | (kept == paint.COPPER)) & ~(kept == paint.BARE) & board
    # Under a part, solder or the printing the copper is hidden: the drawing
    # carries it on there, and it is neither scored for nor against.
    hidden = masks.hidden(lab, board, t)
    photo = cv2.remap(image, mx, my, cv2.INTER_LINEAR, borderValue=(0, 0, 0))
    scaled = lambda mask: cv2.remap(mask.astype(np.uint8), mx, my, cv2.INTER_NEAREST, borderValue=0).astype(bool)
    photo_copper = scaled(copper) & regions["main"]
    photo_board = scaled(board)
    photo_hidden = scaled(hidden)

    # The drawing, whole and its copper alone.
    drawing = render(snapshot["art"], view, css, "", width, height, out / "render")
    copper_only = """
svg *{visibility:hidden}
.mobo__pours,.mobo__pours *,.mobo__copper,.mobo__copper *{visibility:visible}
.mobo__pours path{fill:#fff!important}.mobo__copper path{stroke:#fff!important}
.mobo__pcb{visibility:visible;fill:#000!important;stroke:none!important}"""
    drawn_copper = render(snapshot["art"], view, css, copper_only, width, height, out / "render")[..., 1] > 127
    print_only = """
svg *{visibility:hidden}
.mobo__ink,.mobo__label,.mobo__label *{visibility:visible;stroke:#fff!important}
.mobo__pcb{visibility:visible;fill:#000!important;stroke:none!important}"""
    drawn_ink = render(snapshot["art"], view, css, print_only, width, height, out / "render")[..., 1] > 127
    # The photograph's ink, less the solder's shine, which is as white, and, of what is not a label, the shine on pads' rims and the scraps parts leave showing.
    printed_ink = off_solder(masks.ink(lab, board, main_region, t), solder(lab, board, t), t["silk_pad"], t["solder_open"], t["solder_hole"])
    labels = masks.labelled(lab.shape, main_region)
    joints, pad_radius = soldered(lab, board, main_region, t)
    graphics = off_pads(printed_ink.astype(bool) & ~labels, joints, pad_radius + 2 * t["silk_pad"])
    printed_ink = (printed_ink.astype(bool) & labels) | off_parts(
        graphics, masks.bodies(lab, board, t), t["silk_pad"], t["silk_cut"], t["silk_gap"])
    photo_ink = scaled(printed_ink) & regions["main"]

    # Copper is scored on bare board: inside the main region, off the chips.
    scored = regions["main"] & photo_board & ~photo_hidden
    for chip in snapshot["chips"]:
        scored &= ~inside(gx, gy, chip)
    tolerance = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * int(TOLERANCE * SCALE) + 1,) * 2)
    overall = scores(photo_copper, drawn_copper, scored, tolerance)
    # How square the drawn copper's edges are, hidden or not, off the chips; and the photograph's where it shows.
    drawn_board = scored | (regions["main"] & photo_board & photo_hidden)
    for chip in snapshot["chips"]:
        drawn_board &= ~inside(gx, gy, chip)
    square = squareness(drawn_copper, drawn_board)
    photo_square = squareness(photo_copper, scored)
    # The printing is scored wherever there is board, as nothing is drawn over it here.
    printed = scores(photo_ink, drawn_ink, regions["main"] & photo_board, tolerance)

    columns, rows = TILES
    tiles = []
    for row in range(rows):
        for column in range(columns):
            box = {"x": pcb["x"] + pcb["width"] * column / columns, "y": pcb["y"] + pcb["height"] * row / rows,
                   "width": pcb["width"] / columns, "height": pcb["height"] / rows}
            where = scored & inside(gx, gy, box)
            if where.sum() < 0.2 * box["width"] * box["height"] * SCALE * SCALE:
                continue
            tiles.append({"tile": f"{chr(65 + row)}{column + 1}", "box": [round(box[k]) for k in ("x", "y", "width", "height")],
                          **scores(photo_copper, drawn_copper, where, tolerance)})
    tiles.sort(key=lambda tile: tile["f1"])

    # The pictures.
    compare = np.zeros((height, width, 3), np.uint8)
    compare[scored & photo_copper & drawn_copper] = (255, 255, 255)
    compare[scored & photo_copper & ~drawn_copper] = (60, 60, 255)
    compare[scored & ~photo_copper & drawn_copper] = (255, 230, 60)
    compare[~scored] //= 2
    cv2.imwrite(str(out / "side.png"), np.vstack([photo, drawing]))
    cv2.imwrite(str(out / "blend.png"), cv2.addWeighted(photo, 0.5, drawing, 0.5, 0))
    cv2.imwrite(str(out / "copper.png"), compare)
    where_printed = regions["main"] & photo_board
    ink_compare = np.zeros((height, width, 3), np.uint8)
    ink_compare[where_printed & photo_ink & drawn_ink] = (255, 255, 255)
    ink_compare[where_printed & photo_ink & ~drawn_ink] = (60, 60, 255)
    ink_compare[where_printed & ~photo_ink & drawn_ink] = (255, 230, 60)
    cv2.imwrite(str(out / "printing.png"), ink_compare)
    for rank, tile in enumerate(tiles[:WORST_TILES], 1):
        x, y, w, h = tile["box"]
        crop = (slice(int((y - vy) * SCALE), int((y - vy + h) * SCALE)),
                slice(int((x - vx) * SCALE), int((x - vx + w) * SCALE)))
        strip = np.hstack([photo[crop], drawing[crop], compare[crop]])
        cv2.imwrite(str(out / "tiles" / f"{rank}-{tile['tile']}.png"), strip)

    # A side with no printing has no score for it.
    has_printing = bool(photo_ink.any() or drawn_ink.any())
    stamp = datetime.now(timezone.utc).isoformat(timespec="seconds")
    record = {"at": stamp, "board": config["name"], "copper": overall, "square": square, "tiles": {tile["tile"]: tile["f1"] for tile in tiles}}
    if has_printing:
        record["printing"] = printed
    with (out / "history.jsonl").open("a", encoding="utf-8") as history:
        history.write(json.dumps(record) + "\n")
    printing_line = (
        f"Printing: recall {printed['recall']}, precision {printed['precision']}, F1 {printed['f1']}, IoU {printed['iou']}"
        f" (no tolerance), against the photograph's ink outside what the config leaves unprinted, less solder's shine."
        if has_printing else "Printing: none, in the photograph or the drawing."
    )
    lines = [
        f"# Review of {config['name']}, {stamp}",
        "",
        f"Copper on bare board: recall {overall['recall']}, precision {overall['precision']}, F1 {overall['f1']},"
        f" IoU {overall['iou']} (no tolerance)",
        f"(tolerance {TOLERANCE} units), where the board shows: under parts, solder and printing it is not scored.",
        "In copper.png, red is copper only the photograph has, cyan only the drawing.",
        "",
        f"Copper's edges that run level, upright or at 45 degrees: {square} of the drawing's ({photo_square} of the"
        f" photograph's own, where it shows). Ragged copper scores low here however well it covers.",
        "",
        printing_line,
        "",
        "| Tile | Box (x, y, w, h) | Recall | Precision | F1 |",
        "|---|---|---|---|---|",
        *(f"| {t['tile']} | {', '.join(map(str, t['box']))} | {t['recall']} | {t['precision']} | {t['f1']} |" for t in tiles),
    ]
    (out / "report.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"review-board: {config['name']} copper recall {overall['recall']}, precision {overall['precision']},"
          f" F1 {overall['f1']}, IoU {overall['iou']}")
    if has_printing:
        print(f"review-board: {config['name']} printing recall {printed['recall']}, precision {printed['precision']},"
              f" F1 {printed['f1']}, IoU {printed['iou']}")
    print(f"review-board: {config['name']} copper edges square {square} (the photograph's {photo_square})")
    print("review-board: worst tiles " + ", ".join(f"{t['tile']} {t['f1']}" for t in tiles[:WORST_TILES]))
    found = {"copper": overall["f1"], "square": square} | ({"printing": printed["f1"]} if has_printing else {})
    sys.exit(judge(Path(sys.argv[6]), config["name"], found, "--accept" in sys.argv[7:]))


if __name__ == "__main__":
    main()
