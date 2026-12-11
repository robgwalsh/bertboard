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
from . import font
from .config import DEFAULTS
from .labels import fit, inside_any, mask_of
from .geometry import squared_ring
from .masks import board_mask, edge, erased, metal_rings, plating, unprinted_boxes
from .pads import contacts
from .propose import accepted, labels_json
from .silk import as_arc, circle_through, graphics, straightened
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
