"""Tests of the board toolkit's own logic, on drawings made here rather than
photographs. Run by scripts/test-board-tools.sh in the pinned environment."""

import json
import math
import tempfile
import unittest
from pathlib import Path

import cv2
import numpy as np

from . import config as configs
from . import font, start
from .config import DEFAULTS
from .copper import carried, founded, widths
from .labels import Window, fit, inside_any, mask_of
from .geometry import squared_ring
from .masks import board_mask, edge, erased, hidden, ink, metal_rings, plating, unprinted_boxes
from .pads import contacts, legs, pads
from .photo import squared, turned
from .scores import judge
from .propose import accepted, labels_json
from .trace import trace as trace_region
from .silk import as_arc, circle_through, graphics, off_pads, off_parts, straightened
from .words import letters, words

T = DEFAULTS


def printed(text: str, at: tuple[float, float], size: float, angle: float, shape=(200, 400), width=4) -> np.ndarray:
    """A mask of `text` printed in our font, as a photograph's ink would show it."""
    mask = np.zeros(shape, np.uint8)
    for line in font.text_lines(text, at, size, angle):
        points = np.round(np.array(line) * 4).astype(np.int32).reshape(-1, 1, 2)
        cv2.polylines(mask, [points], False, 1, width, cv2.LINE_8, shift=2)
    return mask


class FontTest(unittest.TestCase):
    def test_samples_arcs_with_both_ends(self) -> None:
        o = font.glyph("O")
        self.assertEqual(len(o), 1)
        xs = [x for x, _ in o[0]]
        self.assertAlmostEqual(min(xs), 0.0, places=6)
        self.assertAlmostEqual(max(xs), font.font()["width"], places=6)

    def test_centres_and_turns_text(self) -> None:
        lines = font.text_lines("I", (100.0, 50.0), 20.0, 90.0)
        points = np.array([p for line in lines for p in line])
        # Turned a quarter clockwise, "I" lies across, centred on its place.
        self.assertAlmostEqual(float(points[:, 1].mean()), 50.0, delta=1.0)
        self.assertGreater(np.ptp(points[:, 0]), np.ptp(points[:, 1]))

    def test_draws_nothing_for_a_character_it_lacks(self) -> None:
        self.assertEqual(font.glyph("中"), [])
        self.assertFalse(font.can_draw("中"))


class WordsTest(unittest.TestCase):
    def test_joins_letters_into_words_by_the_way_they_read(self) -> None:
        mask = printed("C2021", (120, 60), 24, 0) | printed("R12", (300, 120), 24, 270)
        found = words(letters(mask, T), T["text_height"][0])
        self.assertEqual(len(found), 2)
        across = next(word for word in found if word.across)
        self.assertEqual(across.letters, 5)
        # A word's size is its capitals' height, with their strokes' width.
        self.assertTrue(24 <= across.size <= 30)
        down = next(word for word in found if not word.across)
        self.assertEqual(down.letters, 3)

    def test_keeps_words_a_space_apart_apart(self) -> None:
        mask = printed("Q2 C43", (150, 60), 24, 0)
        self.assertEqual(len(words(letters(mask, T), T["text_height"][0])), 2)

    def test_joins_the_dot_of_a_value(self) -> None:
        mask = printed("0.1", (150, 60), 24, 0)
        found = words(letters(mask, T), T["text_height"][0])
        self.assertEqual(len(found), 1)


class LabelsTest(unittest.TestCase):
    def test_fits_a_label_from_a_rough_box(self) -> None:
        mask = printed("C2021", (150.0, 80.0), 24.0, 0.0)
        # A box a few pixels off and a little too big, as review gives one.
        label = {"text": "C2021", "box": [92, 64, 124, 30], "angle": 0}
        fitted = fit(label, mask)
        self.assertAlmostEqual(fitted["at"][0], 150.0, delta=1.5)
        self.assertAlmostEqual(fitted["at"][1], 80.0, delta=1.5)
        self.assertAlmostEqual(fitted["size"], 24.0, delta=1.5)
        self.assertLess(fitted["fit"], 0.06)

    def test_fits_a_label_that_reads_upwards(self) -> None:
        mask = printed("R12", (100.0, 100.0), 24.0, 270.0, shape=(200, 200))
        fitted = fit({"text": "R12", "box": [86, 66, 28, 70], "angle": 270}, mask)
        self.assertAlmostEqual(fitted["at"][1], 100.0, delta=1.5)
        self.assertAlmostEqual(fitted["angle"], 270.0, delta=2)

    def test_letters_set_closer_than_the_ink_fit_worse(self) -> None:
        wide = 1.3 * font.font()["advance"]
        mask = np.zeros((200, 400), np.uint8)
        for line in font.text_lines("SRAM", (200.0, 100.0), 24.0, 0.0, wide):
            points = np.round(np.array(line) * 4).astype(np.int32).reshape(-1, 1, 2)
            cv2.polylines(mask, [points], False, 1, 4, cv2.LINE_8, shift=2)
        columns, rows = np.flatnonzero(mask.any(0)), np.flatnonzero(mask.any(1))
        label = {"text": "SRAM", "angle": 0,
                 "box": [int(columns[0]), int(rows[0]), int(columns[-1] - columns[0] + 1), int(rows[-1] - rows[0] + 1)]}
        window = Window(mask, label, {"size": 24.0})
        # Set close, the letters lie over the middle of the ink and leave its ends unanswered.
        as_printed = window.cost(font.text_lines("SRAM", (200.0, 100.0), 24.0, 0.0, wide), 24.0)
        closer = window.cost(font.text_lines("SRAM", (200.0, 100.0), 24.0, 0.0, 0.6 * wide), 24.0)
        self.assertLess(as_printed, 0.05)
        self.assertGreater(closer, 4 * as_printed + 0.1)
        fitted = fit(label, mask)
        self.assertAlmostEqual(fitted["advance"], wide, delta=0.06)

    def test_masks_a_label_and_knows_what_lies_in_it(self) -> None:
        label = {"text": "C43", "at": [100.0, 50.0], "size": 24.0, "angle": 0.0, "advance": 0.92, "width": 4.0}
        mask = mask_of([label], (100, 200), 3)
        self.assertTrue(mask[50, 100 - 30])
        self.assertFalse(mask[5, 5])
        self.assertTrue(inside_any(np.array([[95.0, 45.0], [105.0, 55.0]]), [label], 0.15))
        self.assertFalse(inside_any(np.array([[95.0, 45.0], [190.0, 55.0]]), [label], 0.15))


class SilkTest(unittest.TestCase):
    def test_fits_a_circle(self) -> None:
        angles = np.linspace(0, math.pi, 40)
        points = np.stack([50 + 20 * np.cos(angles), 60 + 20 * np.sin(angles)], 1)
        cx, cy, radius, residual = circle_through(points)
        self.assertAlmostEqual(cx, 50, places=3)
        self.assertAlmostEqual(cy, 60, places=3)
        self.assertAlmostEqual(radius, 20, places=3)
        self.assertLess(residual, 1e-6)
        arc = as_arc(points + np.random.default_rng(1).normal(0, 0.3, points.shape), T)
        self.assertIsNotNone(arc)

    def test_does_not_take_a_straight_run_for_an_arc(self) -> None:
        points = np.stack([np.linspace(0, 60, 30), np.full(30, 10.0)], 1)
        self.assertIsNone(as_arc(points, T))

    def test_does_not_take_a_small_corner_mark_for_an_arc(self) -> None:
        bend = np.linspace(math.pi, 1.5 * math.pi, 6)
        corner = np.vstack([np.stack([np.zeros(8), np.linspace(14, 4, 8)], 1),
                            np.stack([3 + 3 * np.cos(bend), 3 + 3 * np.sin(bend)], 1),
                            np.stack([np.linspace(4, 14, 8), np.zeros(8)], 1)])
        self.assertIsNone(as_arc(corner, T))
        self.assertEqual(len(straightened(corner, T)), 3)

    def test_squares_a_wobbly_corner(self) -> None:
        wobble = np.random.default_rng(2).normal(0, 0.6, (60, 2))
        run = np.vstack([np.stack([np.linspace(0, 60, 30), np.zeros(30)], 1),
                         np.stack([np.full(30, 60.0), np.linspace(0, 40, 30)], 1)]) + wobble
        legs = straightened(run, T)
        self.assertEqual(len(legs), 3)
        (x0, y0), (x1, y1), (x2, y2) = legs
        self.assertAlmostEqual(y0, y1, places=6)
        self.assertAlmostEqual(x1, x2, places=6)

    def test_traces_an_outline_as_straight_legs(self) -> None:
        mask = np.zeros((120, 160), np.uint8)
        cv2.rectangle(mask, (20, 20), (140, 100), 1, 4)
        shapes = graphics(mask, T)
        points = np.vstack(shapes)
        # Every corner squared: each point lies on one of the outline's four sides.
        on_side = (np.abs(points[:, 0] - 21.5) < 2) | (np.abs(points[:, 0] - 138.5) < 2)
        on_side |= (np.abs(points[:, 1] - 21.5) < 2) | (np.abs(points[:, 1] - 98.5) < 2)
        self.assertTrue(bool(on_side.all()))


def lab_of(bgr: np.ndarray) -> np.ndarray:
    return cv2.cvtColor(bgr.astype(np.uint8), cv2.COLOR_BGR2LAB)


GREEN = (60, 150, 40)
GOLD = (140, 220, 235)
TIN = (150, 155, 152)


class BoardTest(unittest.TestCase):
    def test_traces_the_edge_of_a_board_that_is_not_its_box(self) -> None:
        image = np.full((200, 300, 3), 255, np.uint8)
        # An L-shaped board on white: a notch out of its top left.
        cv2.fillPoly(image, [np.array([[100, 20], [280, 20], [280, 180], [20, 180], [20, 80], [100, 80]])], GREEN)
        outline = edge(lab_of(image), {"board": [10, 10, 280, 180]}, T)
        self.assertEqual(len(outline), 6)
        drawn = np.zeros((200, 300), np.uint8)
        cv2.fillPoly(drawn, [outline.astype(np.int32)], 1)
        self.assertFalse(drawn[40, 50])
        self.assertTrue(drawn[150, 50])

    def test_traces_the_edge_in_its_own_box_and_keeps_the_board_in_its_region(self) -> None:
        image = np.full((200, 300, 3), 255, np.uint8)
        cv2.rectangle(image, (20, 40), (280, 190), GREEN, -1)
        region = {"board": [0, 0, 300, 120], "outline": [0, 0, 300, 200]}
        outline = edge(lab_of(image), region, T)
        self.assertGreater(outline[:, 1].max(), 180)
        mask = board_mask(image.shape, region, outline)
        self.assertTrue(mask[100, 100])
        self.assertFalse(mask[150, 100] or mask[20, 100])

    def test_traces_bare_metal_only_where_asked_with_its_holes_filled(self) -> None:
        image = np.full((300, 400, 3), GREEN, np.uint8)
        cv2.rectangle(image, (10, 10), (390, 140), TIN, -1)
        cv2.circle(image, (200, 70), 12, GREEN, 6)
        cv2.rectangle(image, (10, 200), (390, 290), TIN, -1)
        region = {"board": [0, 0, 400, 300], "places": {}, "plating": [[0, 0, 400, 160]]}
        metal = plating(lab_of(image), region, None, T | {"min_metal": 1000})
        self.assertTrue(metal[70, 200] and metal[20, 20])
        self.assertFalse(metal[150, 200] or metal[250, 200])
        self.assertFalse(plating(lab_of(image), {"places": {}}, None, T).any())

    def test_fills_the_ring_of_a_hole_in_the_metal_that_would_notch_its_edge(self) -> None:
        image = np.full((300, 400, 3), GREEN, np.uint8)
        cv2.rectangle(image, (10, 10), (390, 140), TIN, -1)
        cv2.circle(image, (200, 120), 25, GREEN, -1)
        region = {"board": [0, 0, 400, 300], "places": {}, "plating": [[0, 0, 400, 160]], "holes": [[200, 120], [200, 250]]}
        metal = plating(lab_of(image), region, None, T | {"min_metal": 1000, "metal_ring": 26})
        self.assertTrue(metal[143, 200] or metal[140, 200])
        self.assertTrue(metal[120, 200])
        self.assertFalse(metal[250, 200])
        self.assertFalse(metal_rings(np.zeros((300, 400), bool), region, 26).any())

    def test_keeps_the_rim_between_the_metal_and_the_grey_line_where_the_edge_blends(self) -> None:
        image = np.full((300, 400, 3), 255, np.uint8)
        cv2.rectangle(image, (12, 0), (399, 299), GREEN, -1)
        cv2.rectangle(image, (24, 10), (390, 299), TIN, -1)
        cv2.line(image, (13, 0), (13, 299), TIN, 2)
        # The traced edge's foot is where its box ends, not the board's edge.
        outline = np.array([[12, 0], [399, 0], [399, 280], [12, 280]])
        region = {"board": [0, 0, 400, 300], "places": {}, "plating": [[0, 0, 400, 300]]}
        metal = plating(lab_of(image), region, outline, T | {"min_metal": 1000})
        self.assertTrue(metal[150, 40] and metal[279, 200])
        self.assertFalse(metal[150, 13] or metal[150, 18])

    def test_fills_a_hole_open_to_the_cut_and_keeps_a_keyhole_slot(self) -> None:
        image = np.full((300, 400, 3), 255, np.uint8)
        cv2.rectangle(image, (10, 10), (390, 299), GREEN, -1)
        cv2.rectangle(image, (30, 30), (370, 299), TIN, -1)
        cv2.circle(image, (100, 262), 36, (255, 255, 255), -1)
        cv2.rectangle(image, (195, 60), (213, 100), GREEN, -1)
        cv2.circle(image, (204, 125), 20, (255, 255, 255), -1)
        cv2.rectangle(image, (300, 150), (305, 155), GREEN, -1)
        # The box the edge is traced in cuts the board at its foot.
        region = {"board": [0, 0, 400, 290], "outline": [0, 0, 400, 290], "places": {},
                  "plating": [[0, 0, 400, 300]], "screws": [[100, 262, 36], [204, 125, 20]]}
        outline = np.array([[10, 10], [390, 10], [390, 289], [10, 289]])
        metal = plating(lab_of(image), region, outline, T | {"min_metal": 1000})
        self.assertTrue(metal[262, 100] and metal[288, 100])
        self.assertTrue(metal[125, 204] and metal[152, 302])
        self.assertFalse(metal[80, 204])
        self.assertFalse(metal[20, 20] or metal[150, 20])

    def test_finds_plated_contacts_and_no_round_pads(self) -> None:
        image = np.full((200, 400, 3), GREEN, np.uint8)
        for left in range(20, 320, 60):
            cv2.rectangle(image, (left, 60), (left + 40, 190), GOLD, -1)
        cv2.circle(image, (370, 100), 30, GOLD, -1)
        board = np.ones((200, 400), bool)
        found = contacts(lab_of(image), board, T)
        self.assertEqual(len(found), 5)
        xs = sorted(min(x for x, _ in quad) for quad in found)
        self.assertAlmostEqual(xs[0], 20, delta=1.5)

    def test_erased_printing_is_not_drawn(self) -> None:
        region = {"places": {"mark": [5, 6, 7, 8]}, "erased": ["mark", [50, 50, 10, 10]]}
        mask = erased((100, 100), region)
        self.assertTrue(mask[10, 8] and mask[55, 55])
        self.assertFalse(mask[30, 30])
        self.assertEqual(sorted(unprinted_boxes(region, T)), [(5, 6, 7, 8), (50, 50, 10, 10)])


class GeometryTest(unittest.TestCase):
    def test_squares_a_wavering_outline_into_straight_legs_without_its_bumps(self) -> None:
        top = [(x, 10 + (x // 7) % 3) for x in range(10, 300, 7)]
        notch = [(140, 11), (146, 30), (154, 30), (160, 11)]
        top = [p for p in top if p[0] < 140] + notch + [p for p in top if p[0] > 160]
        right = [(300, y) for y in range(10, 200, 9)]
        bottom = [(x, 200 + (x // 11) % 2) for x in range(300, 10, -11)]
        left = [(10, y) for y in range(200, 10, -9)]
        ring = np.array(top + right + bottom + left, float)
        square = squared_ring(ring, T["metal_simplify"], T["metal_snap"], T["metal_merge"], T["metal_corner"], T["metal_bump"])
        self.assertEqual(len(square), 4)
        for (x0, y0), (x1, y1) in zip(square, np.roll(square, -1, axis=0)):
            self.assertTrue(abs(x1 - x0) < 1e-6 or abs(y1 - y0) < 1e-6)
        self.assertTrue(all(9 <= y <= 12 or 199 <= y <= 202 for _, y in square))

    def test_keeps_a_step_too_deep_to_be_a_bump(self) -> None:
        ring = np.array([(0, 0), (200, 0), (200, 100), (120, 100), (120, 160), (0, 160)], float)
        square = squared_ring(ring, T["metal_simplify"], T["metal_snap"], T["metal_merge"], T["metal_corner"], T["metal_bump"])
        self.assertEqual(len(square), 6)


class ConfigTest(unittest.TestCase):
    def config(self) -> dict:
        return {
            "name": "test",
            "photo": {"url": "u", "sha256": "s", "page": "p", "author": "a", "licence": "l"},
            "regions": {"main": {"board": [0, 0, 10, 10], "places": {"chip": [1, 1, 2, 2]}, "unprinted": ["chip"]}},
        }

    def test_accepts_a_good_config_and_names_what_is_wrong(self) -> None:
        configs.check(self.config())
        bad = self.config()
        bad["regions"]["main"]["unprinted"] = ["nothing"]
        with self.assertRaisesRegex(configs.ConfigError, "unprinted"):
            configs.check(bad)
        bad = self.config()
        bad["regions"]["main"]["thresholds"] = {"silk_l": 1, "nonsense": 2}
        with self.assertRaisesRegex(configs.ConfigError, "nonsense"):
            configs.check(bad)

    def test_checks_how_a_photograph_is_set_square(self) -> None:
        good = self.config()
        good["photo"] |= {"square": [[10, 10], [90, 20], [85, 60], [5, 50]], "aspect": 2.5}
        configs.check(good)
        for change, wrong in (
            ({"turn": 3}, "both turn and square"),
            # Anticlockwise.
            ({"square": [[10, 10], [5, 50], [85, 60], [90, 20]]}, "clockwise"),
            # Crossed.
            ({"square": [[10, 10], [90, 20], [5, 50], [85, 60]]}, "clockwise"),
            ({"aspect": 0}, "aspect"),
        ):
            bad = self.config()
            bad["photo"] |= good["photo"] | change
            with self.assertRaisesRegex(configs.ConfigError, wrong):
                configs.check(bad)
        bad = self.config()
        bad["photo"]["turn"] = 90
        with self.assertRaisesRegex(configs.ConfigError, "turn"):
            configs.check(bad)
        bad = self.config()
        bad["scale"] = 0
        with self.assertRaisesRegex(configs.ConfigError, "scale"):
            configs.check(bad)

    def test_adds_the_reviewed_labels_and_checks_them(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "test.json"
            path.write_text(json.dumps(self.config()), encoding="utf-8")
            draft = [
                {"region": "main", "text": "R1", "box": [1, 2, 3, 4], "angle": 0, "confidence": 0.9},
                {"region": "main", "text": "glint", "box": [5, 6, 7, 8], "angle": 0, "confidence": 0.1, "drop": True},
            ]
            configs.labels_path(path).write_text(labels_json(accepted(draft)), encoding="utf-8")
            loaded = configs.load(path)
            self.assertEqual(loaded["regions"]["main"]["labels"], [{"text": "R1", "box": [1, 2, 3, 4], "angle": 0}])
            configs.labels_path(path).write_text(json.dumps({"main": [{"text": "R1", "box": [1, 2], "angle": 0}]}))
            with self.assertRaisesRegex(configs.ConfigError, "box"):
                configs.load(path)


if __name__ == "__main__":
    unittest.main()


def photographed(turn: float = 0.0) -> np.ndarray:
    """A photograph (BGR) of a board drawn here: green, 600 by 300, on white,
    with a broad pour and two tracks of copper, a row of solder pads and a
    printed word, turned `turn` degrees clockwise."""
    lab = np.full((500, 800, 3), (255, 128, 128), np.uint8)
    cv2.rectangle(lab, (100, 100), (699, 399), (70, 108, 132), -1)
    copper = (140, 102, 152)
    cv2.rectangle(lab, (120, 120), (400, 220), copper, -1)
    cv2.line(lab, (130, 300), (660, 300), copper, 8)
    cv2.line(lab, (130, 340), (660, 340), copper, 16)
    for x in range(450, 680, 40):
        cv2.circle(lab, (x, 160), 12, (200, 128, 132), -1)
    lab[printed("R12 C3", (540, 240), 24, 0, shape=(500, 800)).astype(bool)] = (235, 128, 126)
    return turned(cv2.cvtColor(lab, cv2.COLOR_LAB2BGR), turn)


class PhotoTest(unittest.TestCase):
    def test_turns_a_photograph_on_a_canvas_that_holds_it(self) -> None:
        image = np.full((100, 200, 3), 255, np.uint8)
        image[40:60, 20:180] = 0
        upright = turned(image, 90)
        self.assertEqual(upright.shape[:2], (200, 100))
        # The bar that lay across now stands, and the corners are still background.
        self.assertTrue((upright[100, 45:55] < 128).all())
        self.assertTrue((upright[0, 0] > 200).all())
        self.assertIs(turned(image, 0), image)

    def test_squares_a_board_photographed_from_one_side(self) -> None:
        board = np.full((300, 400, 3), 255, np.uint8)
        cv2.rectangle(board, (100, 100), (299, 199), (0, 0, 0), -1)
        corners = [[110.0, 90.0], [310.0, 120.0], [290.0, 215.0], [95.0, 190.0]]
        seen_from = cv2.getPerspectiveTransform(
            np.array([[100, 100], [300, 100], [300, 200], [100, 200]], np.float32), np.array(corners, np.float32))
        photo = cv2.warpPerspective(board, seen_from, (400, 300), borderValue=(255, 255, 255))
        square = squared(photo, corners, aspect=2.0)
        dark = (square[..., 0] < 128).astype(np.uint8)
        x, y, width, height = cv2.boundingRect(dark)
        # A rectangle again, twice as wide as high, and filled to its corners.
        self.assertAlmostEqual(width / height, 2.0, delta=0.06)
        self.assertGreater(dark[y : y + height, x : x + width].mean(), 0.97)

    def test_refuses_corners_that_send_the_photograph_out_of_bounds(self) -> None:
        image = np.full((100, 100, 3), 255, np.uint8)
        # Sides that meet inside the photograph: its top would lie past the horizon.
        with self.assertRaisesRegex(ValueError, "photo.square"):
            squared(image, [[45.0, 40.0], [55.0, 40.0], [100.0, 60.0], [0.0, 60.0]])


class StartTest(unittest.TestCase):
    def test_measures_a_photograph(self) -> None:
        measured = start.measure(photographed())
        self.assertEqual(measured["turn"], 0.0)
        x, y, width, height = measured["board"]
        self.assertTrue(abs(x - 100) <= 3 and abs(y - 100) <= 3 and abs(width - 600) <= 6 and abs(height - 300) <= 6)
        t = measured["thresholds"]
        # The cuts lie between the board's colour and the copper's.
        self.assertTrue(132 < t["copper_b"] < 152)
        self.assertGreaterEqual(t["copper_a"], 102)
        self.assertLessEqual(t["copper_l"], 140)
        self.assertTrue(t["solder_b"][0] <= 132 <= t["solder_b"][1])
        self.assertTrue(t["silk_b"][0] <= 126 <= t["silk_b"][1])
        # The printing begins where the copper ends, light as that is under soldermask.
        self.assertTrue(140 <= t["silk_l"] < 235)
        self.assertAlmostEqual(measured["scale"], 12 / start.REFERENCE_PAD, delta=0.08)

    def test_finds_the_turn_that_sets_a_board_square(self) -> None:
        measured = start.measure(photographed(turn=7.0))
        self.assertAlmostEqual(measured["turn"], -7.0, delta=0.4)
        self.assertAlmostEqual(measured["board"][2], 600, delta=10)

    def test_writes_a_config_the_loader_accepts(self) -> None:
        photo = {"url": "u", "sha256": "s", "page": "p", "author": "a", "licence": "l"}
        config = start.config_for("some-board", photo, start.measure(photographed(turn=7.0)))
        configs.check(config)
        self.assertIn("turn", config["photo"])
        # The edge is traced in a box whose corners are off the board.
        board, outline = config["regions"]["main"]["board"], config["regions"]["main"]["outline"]
        self.assertTrue(outline[0] < board[0] and outline[1] < board[1] and outline[2] > board[2])
        text = start.written(config)
        self.assertEqual(json.loads(text), config)
        # A box stays on one line.
        self.assertRegex(text, r'"board": \[\d+, \d+, \d+, \d+\]')

    def test_only_commons_pages_are_asked_of_commons(self) -> None:
        self.assertIsNone(start.commons("https://example.org/wiki/File:Board.jpg"))


class TraceTest(unittest.TestCase):
    def test_nothing_in_a_reviewed_labels_box_is_a_pad(self) -> None:
        lab = lab_of(photographed())
        region = {"board": [100, 100, 600, 300], "trace": True, "places": {"board": [100, 100, 600, 300]}}
        # The R's bowl is as thick and round as a joint, and as neutral: a pad, until its word is a label.
        self.assertEqual(len(trace_region(lab, region, T)["pads"]), 7)
        word = {"text": "R12 C3", "box": [470, 220, 140, 40], "angle": 0}
        found = trace_region(lab, region | {"labels": [word]}, T)["pads"]
        self.assertEqual(len(found), 6)
        x, y = found[0]
        labelled = region | {"labels": [word, {"text": "0", "box": [x - 14, y - 14, 28, 28], "angle": 0}]}
        self.assertEqual(trace_region(lab, labelled, T)["pads"], found[1:])


class HiddenCopperTest(unittest.TestCase):
    """Copper under what lies on the board: a pour whose edge runs level
    across the drawing, with a part lying across that edge."""

    def setUp(self) -> None:
        self.board = np.ones((200, 300), bool)
        self.copper = np.zeros((200, 300), bool)
        self.copper[:100] = True
        self.part = np.zeros((200, 300), bool)
        self.part[70:130, 100:200] = True

    def test_what_is_not_green_or_is_white_hides_the_board(self) -> None:
        lab = np.zeros((200, 300, 3), np.uint8)
        lab[:] = (90, 105, 132)  # bare board
        lab[:100] = (150, 105, 152)  # copper
        lab[70:130, 100:200] = (110, 134, 155)  # a ceramic capacitor
        lab[20:26, 20:80] = (230, 128, 128)  # a stroke of ink
        over = hidden(lab, self.board, T)
        self.assertTrue(over[100, 150] and over[23, 50])
        self.assertFalse(over[50, 250] or over[150, 250])
        # Bare board in the part's shadow is not seen clearly; copper beside it is.
        margin, halo = T["hidden_margin"], T["hidden_halo"]
        self.assertTrue(over[130 + halo - 1, 150])
        self.assertFalse(over[70 - margin - 2, 150])

    def test_an_edge_runs_on_straight_under_a_part(self) -> None:
        found = carried(self.copper & ~self.part, self.part, self.board, 60)
        self.assertTrue(np.array_equal(found, self.copper))

    def test_a_part_wholly_on_copper_bites_nothing_out(self) -> None:
        part = np.zeros_like(self.part)
        part[20:60, 100:200] = True
        found = carried(self.copper & ~part, part, self.board, 60)
        self.assertTrue(np.array_equal(found, self.copper))

    def test_copper_is_not_guessed_far_under_a_chip(self) -> None:
        chip = np.zeros_like(self.part)
        chip[10:190, 40:260] = True
        copper = np.ones_like(self.copper)
        found = carried(copper & ~chip, chip, self.board, 30)
        self.assertTrue(found[15, 150] and found[100, 45])
        self.assertFalse(found[100, 150])

    def test_copper_is_not_made_up_under_a_part_that_tracks_run_up_to(self) -> None:
        tracks = np.zeros((200, 300), bool)
        for y in (60, 100, 140):
            tracks[y:y + 6, :100] = True
        tracks[60:66, 200:] = True
        tracks[130:150, 200:] = True
        patch = np.zeros((200, 300), bool)
        patch[40:170, 100:200] = True
        found = carried(tracks, patch, self.board, 120)
        # Nothing is made up between them.
        self.assertLess(int(found[40:170, 100:200].sum()), 6 * 100)

    def test_broad_copper_is_kept_under_a_part_only_where_broad_copper_shows(self) -> None:
        seen = np.zeros((200, 400), bool)
        seen[20:180, 20:120] = True
        seen[90:96, 250:400] = True
        part = np.zeros((200, 400), bool)
        part[60:140, 120:160] = True
        part[60:140, 200:250] = True
        guessed = seen | part
        found = founded(guessed, seen, part, T)
        self.assertTrue(found[60:140, 120:160].all())
        self.assertFalse(found[60:140, 200:250].any())
        self.assertTrue(found[92, 300])

    def test_a_traced_pour_keeps_its_edge_under_a_part(self) -> None:
        lab = np.zeros((300, 500, 3), np.uint8)
        lab[:] = (90, 105, 132)
        lab[:150] = (150, 105, 152)
        lab[120:180, 200:300] = (110, 134, 155)
        region = {"board": [0, 0, 500, 300], "trace": True, "places": {"board": [0, 0, 500, 300]}}
        traced = trace_region(lab, region, T)
        self.assertEqual(len(traced["pours"]), 1)
        (outline,) = traced["pours"][0]
        # One rectangle: the part has bitten no notch out of it.
        self.assertEqual(len(outline), 4)
        self.assertAlmostEqual(float(outline[:, 1].max()), 150, delta=2)


class LegsTest(unittest.TestCase):
    """A resistor lying across the board: its body, a leg each way, and a
    joint at the end of each, one of them half under a capacitor."""

    def setUp(self) -> None:
        self.lab = np.zeros((300, 500, 3), np.uint8)
        self.lab[:] = (150, 105, 152)
        self.board = np.ones((300, 500), bool)
        cv2.rectangle(self.lab, (200, 138), (300, 162), (190, 128, 150), -1)
        for x in (160, 340):
            cv2.circle(self.lab, (x, 150), 14, (200, 128, 132), -1)
        cv2.line(self.lab, (160, 150), (340, 150), (200, 128, 132), 3)
        cv2.rectangle(self.lab, (200, 138), (300, 162), (190, 128, 150), -1)
        self.part = {"kind": "resistor", "ref": "R1", "at": [250, 150]}

    def test_finds_the_joint_at_each_end(self) -> None:
        (joints,) = legs(self.lab, self.board, [self.part], T)
        self.assertEqual(len(joints), 2)
        for (x, y), expected in zip(joints, (160, 340)):
            self.assertAlmostEqual(x, expected, delta=3)
            self.assertAlmostEqual(y, 150, delta=3)

    def test_finds_a_joint_half_under_another_part(self) -> None:
        cv2.rectangle(self.lab, (310, 100), (338, 200), (110, 134, 155), -1)
        (joints,) = legs(self.lab, self.board, [self.part], T)
        self.assertEqual(len(joints), 2)

    def test_a_part_with_one_joint_showing_has_none(self) -> None:
        cv2.rectangle(self.lab, (305, 100), (400, 200), (110, 134, 155), -1)
        self.assertEqual(legs(self.lab, self.board, [self.part], T), [[]])

    def test_a_ceramic_disc_is_not_given_joints_a_resistors_length_apart(self) -> None:
        self.assertEqual(legs(self.lab, self.board, [self.part | {"kind": "ceramic"}], T), [[]])

    def test_a_part_keeps_the_legs_its_config_gives_and_no_other_part_takes_them(self) -> None:
        cv2.rectangle(self.lab, (305, 100), (400, 200), (110, 134, 155), -1)
        hidden = self.part | {"legs": [[160, 150], [340, 150]]}
        beside = {"kind": "resistor", "at": [100, 150]}
        cv2.circle(self.lab, (40, 150), 14, (200, 128, 132), -1)
        self.assertEqual(legs(self.lab, self.board, [beside, hidden], T), [[], [(160, 150), (340, 150)]])
        self.assertEqual(len(legs(self.lab, self.board, [beside, self.part], T)[0]), 2)

    def test_a_part_that_stands_on_its_legs_has_none(self) -> None:
        self.assertEqual(legs(self.lab, self.board, [self.part | {"kind": "electrolytic"}], T), [[]])

    def test_glare_on_the_body_is_not_a_joint(self) -> None:
        cv2.circle(self.lab, (285, 150), 10, (200, 128, 132), -1)
        (joints,) = legs(self.lab, self.board, [self.part], T)
        self.assertEqual([x for x, _ in joints], [160, 340])

    def test_finds_the_joints_of_a_part_that_leans_off_its_footprint(self) -> None:
        (joints,) = legs(self.lab, self.board, [self.part | {"at": [245, 120]}], T)
        self.assertEqual(len(joints), 2)

    def test_no_joint_is_two_parts(self) -> None:
        # A second resistor below the first, its own joints hidden: it does not take the first's.
        below = {"kind": "resistor", "ref": "R2", "at": [250, 180]}
        first, second = legs(self.lab, self.board, [below, self.part], T)
        self.assertEqual(first, [])
        self.assertEqual(len(second), 2)

    def test_a_joint_is_the_parts_and_not_a_pad_as_well(self) -> None:
        # Joints clear of their legs are round, and found as pads too.
        lab = np.zeros((300, 500, 3), np.uint8)
        lab[:] = (150, 105, 152)
        for x in (160, 340):
            cv2.circle(lab, (x, 150), 14, (200, 128, 132), -1)
        region = {"board": [0, 0, 500, 300], "trace": True, "places": {"board": [0, 0, 500, 300]}}
        self.assertEqual(len(trace_region(lab, region, T)["pads"]), 2)
        traced = trace_region(lab, region | {"parts": [self.part]}, T)
        self.assertEqual(traced["pads"], [])
        self.assertEqual(len(traced["legs"][0]), 2)


class PadsTest(unittest.TestCase):
    def test_a_joint_with_solder_run_down_its_track_is_still_a_pad(self) -> None:
        lab = np.zeros((200, 300, 3), np.uint8)
        lab[:] = (150, 105, 152)
        solder_grey = (200, 128, 132)
        cv2.circle(lab, (80, 100), 14, solder_grey, -1)
        cv2.circle(lab, (200, 100), 14, solder_grey, -1)
        cv2.line(lab, (200, 100), (200, 150), solder_grey, 5)
        found, radius = pads(lab, np.ones((200, 300), bool), T)
        self.assertEqual(len(found), 2)
        for (x, y), expected in zip(found, (80, 200)):
            self.assertAlmostEqual(x, expected, delta=2)
            self.assertAlmostEqual(y, 100, delta=3)
        self.assertAlmostEqual(radius, 14, delta=2)


class PatchesTest(unittest.TestCase):
    def test_a_filled_mark_is_traced_filled_only_where_the_config_names_it(self) -> None:
        lab = np.zeros((300, 400, 3), np.uint8)
        lab[:] = (70, 108, 132)
        white_ink = (235, 128, 126)
        cv2.fillPoly(lab, [np.array([[100, 100], [180, 100], [180, 180]], np.int32)], white_ink)
        cv2.rectangle(lab, (260, 100), (340, 180), white_ink, -1)
        cv2.line(lab, (60, 240), (340, 240), white_ink, 4)
        region = {"board": [0, 0, 400, 300], "trace": True, "places": {"board": [0, 0, 400, 300]}}
        self.assertEqual(trace_region(lab, region, T)["patches"], [])
        (shape,) = trace_region(lab, region | {"patches": [[80, 80, 120, 120]]}, T)["patches"]
        (ring,) = shape
        # Three sides; the thin tips of its sharp corners may be cut square.
        self.assertLessEqual(len(ring), 5)
        self.assertAlmostEqual(cv2.contourArea(np.array(ring, np.float32)), 3200, delta=400)


class ShadedInkTest(unittest.TestCase):
    """A printed line that runs from the light into a part's shade, and a
    mark that is wholly in shade, as a solder joint's rim looks."""

    def setUp(self) -> None:
        self.lab = np.zeros((120, 300, 3), np.uint8)
        self.lab[:] = (110, 105, 150)
        self.lab[:, 150:, 0] = 80
        cv2.line(self.lab, (20, 40), (149, 40), (220, 128, 128), 5)
        cv2.line(self.lab, (150, 40), (280, 40), (150, 128, 128), 5)
        cv2.line(self.lab, (170, 90), (280, 90), (150, 128, 128), 5)
        self.board = np.ones((120, 300), bool)
        self.region = {"places": {}}
        self.t = T | {"edge_margin": 0}

    def test_ink_in_shade_that_runs_on_from_ink_in_the_light_is_printing(self) -> None:
        found = ink(self.lab, self.board, self.region, self.t)
        self.assertTrue(found[40, 30:270].all())

    def test_ink_in_shade_alone_is_not_trusted(self) -> None:
        found = ink(self.lab, self.board, self.region, self.t)
        self.assertFalse(found[90].any())
        self.assertTrue(ink(self.lab, self.board, self.region, self.t, faint=True)[90, 180:270].all())


class ThickWhiteTest(unittest.TestCase):
    """An outline printed round a row of solder joints, touching each: the
    joints are white thicker than any stroke, the outline is not."""

    def setUp(self) -> None:
        self.lab = np.zeros((160, 320, 3), np.uint8)
        self.lab[:] = (110, 105, 150)
        white = (220, 128, 128)
        cv2.rectangle(self.lab, (30, 50), (290, 110), white, 4)
        for x in (70, 130, 190, 250):
            cv2.circle(self.lab, (x, 94), 16, white, -1)
        self.found = ink(self.lab, np.ones((160, 320), bool), {"places": {}}, T | {"edge_margin": 0})

    def test_the_outline_is_kept_where_it_stands_clear_of_the_joints(self) -> None:
        self.assertTrue(self.found[50, 60:260].all())
        self.assertTrue(self.found[60:80, 30].all() and self.found[60:80, 290].all())

    def test_the_joints_are_not_printing(self) -> None:
        for x in (70, 130, 190, 250):
            self.assertFalse(self.found[84:104, x - 8 : x + 8].any())


class ScrapsTest(unittest.TestCase):
    def test_a_short_piece_of_ink_beside_a_part_is_left_out(self) -> None:
        ink = np.zeros((200, 300), np.uint8)
        ink[100:104, 60:80] = 1  # a symbol's end, showing beside the part
        ink[40:44, 20:280] = 1  # an outline that runs past it
        ink[160:164, 200:220] = 1  # a mark on clear board
        part = np.zeros((200, 300), bool)
        part[44:140, 80:160] = True
        kept = off_parts(ink, part, T["silk_pad"], T["silk_cut"], T["silk_gap"])
        self.assertFalse(kept[102, 70])
        self.assertTrue(kept[42, 150] and kept[162, 210])

    def test_shine_on_a_pads_rim_is_left_out_and_a_line_passing_the_pad_kept(self) -> None:
        ink = np.zeros((120, 200), np.uint8)
        ink[44:48, 62:70] = 1  # shine on the rim
        ink[70:74, 20:180] = 1  # a line that passes under the pad
        kept = off_pads(ink, [(60, 60)], 18)
        self.assertFalse(kept[46, 65])
        self.assertTrue(kept[72, 60] and kept[72, 150])

    def test_a_symbol_in_two_short_pieces_beside_a_part_is_kept_whole(self) -> None:
        ink = np.zeros((200, 300), np.uint8)
        for x in (100, 112):  # a capacitor's symbol: two plates, each with its lead
            ink[150:190, x : x + 4] = 1
        ink[168:172, 80:100] = 1
        ink[168:172, 116:136] = 1
        part = np.zeros((200, 300), bool)
        part[44:148, 80:160] = True
        kept = off_parts(ink, part, T["silk_pad"], T["silk_cut"], T["silk_gap"])
        self.assertTrue((kept == ink).all())


class TrackWidthTest(unittest.TestCase):
    def test_measures_each_track_where_it_is_on_copper(self) -> None:
        tracks = np.zeros((120, 300), np.uint8)
        cv2.line(tracks, (20, 30), (280, 30), 1, 6)
        cv2.line(tracks, (20, 80), (130, 80), 1, 14)
        cv2.line(tracks, (170, 80), (280, 80), 1, 14)
        lines = [np.array([[20, 31], [280, 29]]), np.array([[20, 80], [280, 80]]), np.array([[20, 110], [280, 110]])]
        thin, broad, nowhere = widths(lines, tracks, 3.0, 9.0)
        # OpenCV draws a line of thickness 6 seven pixels wide.
        self.assertAlmostEqual(thin, 7, delta=1.5)
        # The gap the line was carried across does not narrow it.
        self.assertAlmostEqual(broad, 15, delta=1.5)
        self.assertEqual(nowhere, 9.0)


class ScoresTest(unittest.TestCase):
    def test_fails_a_review_that_scores_lower_than_accepted(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "scores.json"
            self.assertIn("no accepted scores", judge(path, "b", {"copper": 0.9}, False) or "")
            self.assertIsNone(judge(path, "b", {"copper": 0.9, "printing": 0.8}, True))
            self.assertIsNone(judge(path, "b", {"copper": 0.9, "printing": 0.85}, False))
            self.assertIn("copper 0.9 -> 0.89", judge(path, "b", {"copper": 0.89, "printing": 0.8}, False) or "")
            # Printing that is no longer scored at all has fallen too.
            self.assertIn("printing 0.8 -> none", judge(path, "b", {"copper": 0.9}, False) or "")
            self.assertIsNone(judge(path, "a", {"copper": 0.5}, True))
            self.assertEqual(list(json.loads(path.read_text(encoding="utf-8"))), ["a", "b"])


class ScaleTest(unittest.TestCase):
    def test_sizes_follow_the_photographs_scale(self) -> None:
        config = {"scale": 2, "thresholds": {"min_trace": 5}}
        t = configs.thresholds(config, {"thresholds": {"silk_pad": 1}})
        self.assertEqual(t["pour_width"], 2 * DEFAULTS["pour_width"])
        self.assertEqual(t["pad_area"], [4 * area for area in DEFAULTS["pad_area"]])
        self.assertEqual(t["silk_simplify"], 2 * DEFAULTS["silk_simplify"])
        # Colours do not scale, what is switched off stays off, and a config's own numbers win.
        self.assertEqual(t["copper_b"], DEFAULTS["copper_b"])
        self.assertEqual(t["solder_hole"], 0)
        self.assertEqual((t["min_trace"], t["silk_pad"]), (5, 1))
        self.assertEqual(configs.thresholds({}, {}), DEFAULTS)

    def test_every_size_is_a_threshold(self) -> None:
        self.assertLessEqual(set(configs.LENGTHS) | set(configs.AREAS), set(DEFAULTS))
        self.assertFalse(set(configs.LENGTHS) & set(configs.AREAS))
