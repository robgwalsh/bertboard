"""Tests of the die tracer, on masks drawn here."""

import unittest

import cv2
import numpy as np

from .die import Die, classified, drawn, path, rings, smoothed, traced


def mask(width: int, height: int) -> np.ndarray:
    """An empty mask: transparent all over."""
    return np.zeros((height, width, 4), np.uint8)


def paint(image: np.ndarray, colour: tuple[int, int, int], x0: int, y0: int, x1: int, y1: int) -> None:
    """Paints a box of `image`, in OpenCV's order of blue, green and red."""
    image[y0:y1, x0:x1] = (*colour, 255)


RED, GREEN, BLUE = (0, 0, 255), (0, 255, 0), (255, 0, 0)


class ClassifiedTest(unittest.TestCase):
    def test_colours_are_the_kinds_and_black_is_none(self) -> None:
        image = mask(40, 10)
        for index, colour in enumerate((RED, GREEN, BLUE, (0, 0, 0))):
            paint(image, colour, index * 10, 0, index * 10 + 10, 10)
        self.assertEqual(classified(image)[5, 5::10].tolist(), [1, 2, 3, 0])

    def test_a_clear_pixel_is_no_metal_whatever_its_colour(self) -> None:
        image = mask(4, 4)
        image[:, :, :3] = RED
        self.assertFalse(classified(image).any())


class OutlineTest(unittest.TestCase):
    def setUp(self) -> None:
        # A ring with a hole, a piece inside the hole, and two that meet at a corner.
        self.metal = np.zeros((60, 80), bool)
        self.metal[5:45, 5:45] = True
        self.metal[15:35, 15:35] = False
        self.metal[20:30, 20:30] = True
        self.metal[10:20, 50:60] = True
        self.metal[20:30, 60:70] = True

    def test_outlines_fill_to_the_metal_exactly(self) -> None:
        filled = drawn(rings(self.metal), (80, 60))
        self.assertTrue((filled == self.metal).all())

    def test_a_slanted_edge_is_a_line_and_a_square_corner_stays(self) -> None:
        image = np.zeros((200, 200), np.uint8)
        cv2.fillPoly(image, [np.array([(20, 20), (180, 20), (180, 60), (60, 180), (20, 180)], np.int32)], 1)
        (ring,) = rings(image > 0)
        short = smoothed(ring, 4)
        self.assertGreater(len(ring), 100)
        self.assertLess(len(short), 9)
        self.assertIn((20, 20), short)

    def test_the_path_is_each_leg_by_how_far_it_goes(self) -> None:
        self.assertEqual(path([[(1, 2), (5, 2), (5, 9), (3, 11)]]), "M1 2h4v7l-2 2z")


class TracedTest(unittest.TestCase):
    def setUp(self) -> None:
        image = mask(120, 100)
        paint(image, RED, 0, 0, 120, 10)
        paint(image, GREEN, 0, 90, 120, 100)
        # A pad with a wire from it, and other metal that does not touch it.
        paint(image, BLUE, 10, 20, 40, 50)
        paint(image, BLUE, 40, 30, 100, 36)
        paint(image, BLUE, 10, 60, 100, 70)
        self.die = Die(classified(image))

    def test_a_pad_is_all_the_metal_in_one_piece_with_it(self) -> None:
        result = traced(self.die, 4, [[25, 35], [60, 5]])
        filled = drawn([[(10, 20), (40, 20), (40, 30), (100, 30), (100, 36), (40, 36), (40, 50), (10, 50)]], (120, 100))
        self.assertEqual(np.count_nonzero(filled), 30 * 30 + 60 * 6)
        self.assertEqual(result.pads[0].count("M"), 1)
        # One on a supply has no metal of its own.
        self.assertEqual(result.pads[1], "")
        self.assertEqual(result.overlap, {"power": 1.0, "ground": 1.0, "signal": 1.0})

    def test_a_pad_off_the_metal_is_an_error(self) -> None:
        with self.assertRaises(ValueError):
            traced(self.die, 4, [[110, 45]])


if __name__ == "__main__":
    unittest.main()
