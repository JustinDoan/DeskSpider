import unittest

import numpy as np

from geometry_core import SIZE, propose


class EmptyGeometryTest(unittest.TestCase):
    def test_empty_and_smooth_backgrounds_have_no_box_proposals(self):
        w, h = SIZE
        ramp = np.tile(np.linspace(40, 180, w, dtype=np.uint8), (h, 1))
        for gray in [np.full((h, w), 95, np.uint8), ramp]:
            with self.subTest(maximum=int(gray.max())):
                boxes, _ = propose(np.repeat(gray[..., None], 3, axis=2), paragraphs=True)
                self.assertEqual(len(boxes), 0)

    def test_a_small_control_on_the_same_background_still_has_candidates(self):
        image = np.full((SIZE[1], SIZE[0], 3), 95, np.uint8)
        image[240:263, 475:551] = [125, 162, 148]
        boxes, _ = propose(image, paragraphs=True)
        self.assertTrue(any(np.abs(box[:4] - [475, 240, 551, 263]).max() <= 2 for box in boxes))


if __name__ == "__main__":
    unittest.main()
