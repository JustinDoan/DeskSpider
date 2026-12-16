"""CPU-only tests. Build geometry_features.dll for native parity coverage."""
import unittest
from unittest.mock import patch

import cv2
import numpy as np

import geometry_accel
from geometry_core import local_features
from shape_refinement import refine_shapes


class LayoutTest(unittest.TestCase):
    @unittest.skipIf(geometry_accel._color is None,"optional Windows kernel")
    def test_streamed_features_match_reference_on_cropped_strided_frames(self):
        rng=np.random.default_rng(772)
        for w,h in [(117,48),(960,540)]:
            img=rng.integers(256,size=(h,w+7,3),dtype=np.uint8)[:,2:2+w]
            gray=cv2.cvtColor(img,cv2.COLOR_RGB2GRAY)
            xy=rng.integers([0,0],[w-15,h-15],size=(128,2))
            boxes=np.column_stack([xy,xy+rng.integers(6,15,size=xy.shape)])
            boxes[0]=[0,0,w,h]
            inner=boxes+[2,2,-2,-2]
            outer=(boxes+[-2,-2,2,2]).clip(0,[w,h,w,h])
            self.assertIsNotNone(geometry_accel.color_stats(img,inner,outer))
            actual=local_features(img,gray,boxes,inner,outer)
            with patch.object(geometry_accel,"_color",None):
                reference=local_features(img,gray,boxes,inner,outer)
            np.testing.assert_array_equal(actual,reference)

    def test_text_fragments_require_actual_replacement_floors(self):
        image=np.full((140,320,3),220,np.uint8)
        rows=[(40,40,220,52,-1,220),(40,60,180,72,-1,220)]
        boxes=[(40,40,220,52),(80,40,150,52),(40,40,220,72),
               (28,30,233,82),(55,44,62,49),(230,40,288,52)]
        labels=[dict(id=str(i),x1=x,y1=y,x2=r,y2=b,type="box",mode="solid",
                     confidence=.97 if i==1 else .82) for i,(x,y,r,b) in enumerate(boxes)]
        def detect(skip):
            with patch("shape_refinement.decorative",side_effect=lambda g,b:b==skip), \
                 patch("shape_refinement.preview_box",return_value=False):
                return refine_shapes(image,(1,0,0,320,140),labels,rows=rows)
        result=detect(None)
        self.assertEqual([r["id"] for r in result if r["type"]=="box"],["3","4","5"])
        self.assertEqual([r["confidence"] for r in result if r["type"]=="floor"],[.97,.82])
        self.assertIn("2",{r["id"] for r in detect(rows[1][:4])})
        self.assertIn("1",{r["id"] for r in detect(rows[0][:4])})


if __name__=="__main__":
    unittest.main()
