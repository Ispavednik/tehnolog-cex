import hashlib
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import numpy as np
import cv2
from drawing_vision import extract, parse_tokens, recognize, paired_section_trace, thin_broken_section_trace, recognize_dimension


class VisionEvidenceTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path = Path(self.tmp.name) / "sheet.png"
        img = np.full((650, 900), 255, dtype=np.uint8)
        # Synthetic independent profile: horizontal, vertical, horizontal, vertical.
        cv2.line(img,(70,120),(180,120),0,4)
        cv2.line(img,(180,120),(180,260),0,4)
        cv2.line(img,(180,260),(380,260),0,4)
        cv2.line(img,(380,260),(380,100),0,4)
        # Distinct projection with two holes and a dimension annotation.
        cv2.rectangle(img,(470,90),(830,300),0,3)
        for x in (550,700):
            cv2.circle(img,(x,190),25,0,3)
        cv2.putText(img,"R12  55  130",(80,460),cv2.FONT_HERSHEY_SIMPLEX,1.6,0,3)
        cv2.imwrite(str(self.path), img)

    def test_original_bytes_and_coordinates(self):
        original = self.path.read_bytes()
        r = extract(self.path, [{"id":"profile","role":"section","bbox":[40,60,370,240]}],ocr=False)
        self.assertEqual(r["image"]["sha256"],hashlib.sha256(original).hexdigest())
        self.assertEqual(self.path.read_bytes(),original)
        self.assertIsNone(r["bend_count"])
        self.assertEqual(r["status"],"evidence_only")
        lines=r["regions"][0]["geometry"]["lines"]
        self.assertTrue(any(l["length_px"]>150 and min(l["angle_deg"],180-l["angle_deg"])<5 for l in lines))
        self.assertTrue(any(l["length_px"]>110 and abs(l["angle_deg"]-90)<5 for l in lines))
        for l in lines:
            for x,y in (l["start"],l["end"]):
                self.assertTrue(40<=x<410 and 60<=y<300)

    def test_projection_circle_candidates(self):
        r=extract(self.path,[{"id":"front","role":"projection","bbox":[450,70,400,260]}],ocr=False)
        circles=r["regions"][0]["geometry"]["circles"]
        for target in [(550,190),(700,190)]:
            self.assertTrue(any(abs(c["center"][0]-target[0])<5 and abs(c["center"][1]-target[1])<5 and abs(c["radius_px"]-25)<5 for c in circles))
        self.assertTrue(all(c["status"]=="candidate_not_hole" for c in circles))

    def test_automatic_region_proposals_remain_unclassified(self):
        from drawing_vision import propose_regions
        img = np.full((900, 1400), 255, dtype=np.uint8)
        # Two separated drawing groups with dimensions/outline-like strokes.
        cv2.rectangle(img, (90, 100), (500, 360), 0, 3)
        cv2.line(img, (70, 400), (520, 400), 0, 2)
        cv2.putText(img, "80 40 R12", (130, 450), cv2.FONT_HERSHEY_SIMPLEX, 1.2, 0, 2)
        cv2.rectangle(img, (850, 130), (1280, 520), 0, 3)
        cv2.circle(img, (960, 300), 35, 0, 3)
        cv2.circle(img, (1160, 300), 35, 0, 3)
        regions = propose_regions(img)
        self.assertGreaterEqual(len(regions), 2)
        self.assertTrue(all(r["role"] == "unclassified" for r in regions))
        self.assertTrue(all(r["status"] == "candidate_region" for r in regions))
        self.assertTrue(all(0 <= r["bbox"][0] < 1400 and 0 <= r["bbox"][1] < 900 for r in regions))
        self.assertLessEqual(len(propose_regions(img, max_regions=1)), 1)

    def test_invalid_region(self):
        with self.assertRaises(ValueError):
            extract(self.path,[{"id":"x","role":"section","bbox":[850,0,100,100]}],ocr=False)

    def test_raster_stroke_pattern_handles_diagonal_and_short_dash_gaps(self):
        from drawing_vision import stroke_pattern
        img = np.zeros((160, 360), dtype=np.uint8)
        for x in range(10, 340, 28):
            cv2.line(img, (x, 30), (min(x+13, 340), 30), 255, 2)
            end_x = min(x+13, 339)
            y_at = lambda px: round(80 + (px-10)*30/329)
            cv2.line(img, (x, y_at(x)), (end_x, y_at(end_x)), 255, 2)
        self.assertEqual(stroke_pattern(img, (10,30), (339,30))["pattern_candidate"], "dashed")
        self.assertEqual(stroke_pattern(img, (10,80), (339,110))["pattern_candidate"], "dashed")

    def test_stroke_pattern_is_independent_of_sampling_density(self):
        from drawing_vision import stroke_pattern
        dotted = np.zeros((80, 300), dtype=np.uint8)
        dashed = np.zeros_like(dotted)
        # Exact binary raster masks; no drawing library or antialiasing involved.
        for x in range(10, 290, 8):
            dotted[40, x-1:x+2] = 255
            dotted[39:42, x] = 255
        for x in range(10, 290, 28):
            dashed[39:42, x:x+14] = 255
            dashed[40, x-1:x+15] = 255
        for samples in (20, 120, 700, 1000):
            with self.subTest(samples=samples):
                self.assertEqual(stroke_pattern(dotted, (10,40), (290,40), samples)["pattern_candidate"], "dotted")
                self.assertEqual(stroke_pattern(dashed, (10,40), (290,40), samples)["pattern_candidate"], "dashed")

    def test_raster_stroke_pattern_is_evidence_not_semantic_classification(self):
        from drawing_vision import stroke_pattern
        continuous = np.zeros((80, 300), dtype=np.uint8)
        cv2.line(continuous, (10, 40), (290, 40), 255, 2)
        dashed = np.zeros((80, 300), dtype=np.uint8)
        for x in range(10, 290, 28):
            cv2.line(dashed, (x, 40), (min(x+13, 290), 40), 255, 2)
        dotted = np.zeros((80, 300), dtype=np.uint8)
        for x in range(10, 290, 8):
            cv2.circle(dotted, (x, 40), 1, 255, -1)
        self.assertEqual(stroke_pattern(continuous, (10,40), (290,40))["pattern_candidate"], "continuous")
        self.assertEqual(stroke_pattern(dashed, (10,40), (290,40))["pattern_candidate"], "dashed")
        self.assertEqual(stroke_pattern(dotted, (10,40), (290,40))["pattern_candidate"], "dotted")
        self.assertTrue(all(stroke_pattern(m, (10,40), (290,40))["status"] == "raster_style_evidence_only"
                            for m in (continuous, dashed, dotted)))

    def test_numeric_token_gets_only_unverified_nearby_line_candidates(self):
        from drawing_vision import relate_numeric_tokens
        tokens = [{"text":"R12","confidence":90,"bbox":[90,90,30,20],
                   "candidate":{"kind":"radius","value":12},"status":"unverified"}]
        lines = [
            {"start":[70,130],"end":[150,130],"angle_deg":0},
            {"start":[300,300],"end":[400,300],"angle_deg":0}
        ]
        result = relate_numeric_tokens(tokens, lines, max_distance_px=50)
        self.assertEqual(result[0]["association_status"], "unverified_spatial_candidates")
        self.assertEqual([x["line_index"] for x in result[0]["nearby_lines"]], [0])
        self.assertEqual(result[0]["nearby_lines"][0]["status"], "spatial_candidate_only")
        self.assertEqual(result[0]["candidate"], {"kind":"radius","value":12})
        self.assertEqual(relate_numeric_tokens(tokens, lines, max_distance_px=5)[0]["association_status"], "no_nearby_line")

    def test_parse_tokens_unverified(self):
        tsv="left\ttop\twidth\theight\tconf\ttext\n10\t20\t30\t40\t91.5\tR12\n0\t0\t10\t10\t42\t16,5\n"
        tokens=parse_tokens(tsv,(5,7))
        self.assertEqual(tokens[0]["bbox"],[15,27,30,40])
        self.assertEqual(tokens[0]["candidate"],{"kind":"radius","value":12})
        self.assertEqual(tokens[1]["candidate"]["value"],16.5)
        self.assertTrue(all(x["status"]=="unverified" for x in tokens))

    def test_ocr_unavailable_explicit(self):
        with patch("drawing_vision.shutil.which",return_value=None):
            self.assertEqual(recognize(np.zeros((50,50),np.uint8),"rus+eng",(0,0))["status"],"unavailable")

    def test_tsv_quote_does_not_swallow_following_rows(self):
        tsv='level\tleft\ttop\twidth\theight\tconf\ttext\n5\t1\t2\t3\t4\t50\t"\n5\t7\t8\t9\t10\t90\tR12\n'
        result=parse_tokens(tsv)
        self.assertEqual([t["text"] for t in result],['"','R12'])

    def test_paired_edges_three_legs(self):
        img=np.full((420,750),255,np.uint8)
        for a,b in [((80,75),(230,75)),((80,99),(230,99)),
                    ((250,120),(250,285)),((274,120),(274,285)),
                    ((295,305),(550,305)),((295,329),(550,329))]:
            cv2.line(img,a,b,0,5)
        r=paired_section_trace(img,(0,0))
        self.assertEqual(r["status"],"candidate_open_chain")
        self.assertEqual(r["candidate_bends"],2)
        self.assertEqual(len(r["ordered_pairs"]),3)

    def test_ambiguous_or_blank_section_not_guessed(self):
        for fn in (paired_section_trace,thin_broken_section_trace):
            r=fn(np.full((300,500),255,np.uint8),(0,0))
            self.assertEqual(r["status"],"unresolved")
            self.assertIsNone(r["candidate_bends"])

    def test_thin_broken_section(self):
        img=np.full((320,180),255,np.uint8)
        for a,b in [((25,25),(75,25)),((25,25),(25,112)),
                    ((25,145),(25,280)),((25,280),(115,280)),
                    ((115,280),(115,205)),((115,205),(165,205))]:
            cv2.line(img,a,b,0,7)
        r=thin_broken_section_trace(img,(0,0))
        self.assertEqual(r["candidate_bends"],4)
        self.assertEqual(len(r["collinear_merges"]),1)

    def test_dimension_alternatives_keep_unverified_status(self):
        img=np.full((60,150),255,np.uint8)
        cv2.putText(img,"R12",(7,43),cv2.FONT_HERSHEY_SIMPLEX,1.4,0,3)
        r=recognize_dimension(img,(100,200),0)
        if r["status"]=="unavailable":
            self.skipTest("tesseract unavailable")
        self.assertEqual(r["status"],"unverified")
        self.assertEqual(r["bbox"],[100,200,150,60])
        self.assertEqual(len(r["alternatives"]),3)
        self.assertTrue(any(a.get("candidate")=={"kind":"radius","value":12.0} for a in r["alternatives"]))

    def test_real_ocr_clean_numbers(self):
        r=extract(self.path,[{"id":"text","role":"notes","bbox":[50,390,600,100]}],languages="eng")
        ocr=r["regions"][0]["ocr"]
        if ocr["status"]=="unavailable":
            self.skipTest(ocr["reason"])
        self.assertEqual(ocr["status"],"ok")
        values=[t["candidate"]["value"] for t in ocr["tokens"] if t["candidate"]]
        self.assertIn(55,values)
        self.assertIn(130,values)


if __name__=="__main__":
    unittest.main()

