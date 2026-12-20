# Slesar PRO 3.0 — drawing vision laboratory (phase 1)

Independent Python prototype, not part of the shipped Android APK.

## Run

Python 3.10+:
```
python -m pip install -r requirements.txt
python -m unittest -v
python drawing_vision.py photo.jpg --output evidence.json
```
Install Tesseract and its Russian and English language data separately if OCR is wanted.
Use `--no-ocr` for geometry-only operation. A missing OCR engine or requested language is reported, not silently fabricated.

To isolate views, provide `--regions regions.json`. Coordinates are full-resolution source pixels:
```json
[
  {"id": "section", "role": "section", "bbox": [100, 80, 600, 400]},
  {"id": "title", "role": "title_block", "bbox": [720, 840, 400, 160]}
]
```
Example coordinates are illustrative, not calibrated for any specific sheet.

## Data contract
- Original bytes and SHA-256 are preserved; no JPEG recompression or downscaling.
- A grayscale analysis copy is thresholded. Lines, contours and circle candidates use source-image pixel coordinates.
- OCR returns raw tokens, bounding boxes, recognition confidence and tentative numeric parses.
- A number does not become a thickness, radius, or length without association with the correct dimension arrows and physical feature.
- Separate caller-selected regions prevent projections from being combined. Automatic region identification, text-to-dimension attachment and exact arc reconstruction are **not implemented**. The optional tentative section trace is described below.
- A circle candidate is not necessarily a hole. Multiple contours may be the inner and outer boundaries of the same feature.
- Evidence does not contain executable agent commands. No pixel value is interpreted as millimetres.

## Raster stroke continuity evidence (phase 4, experimental)

Detected segments now include a raster continuity descriptor (`continuous`, `dashed`, `dotted`, `interrupted`, or `uncertain`) based on sampled ink coverage and visible runs. Sampling density adapts to segment length to avoid aliasing short dash gaps. This describes only pixels along the detected segment. It does NOT identify a line as an object contour, dimension line, axis, hidden edge, or bend line. Hough segmentation can split a long dashed line into separate segments, so this evidence must be combined with longer-range line reconstruction before semantic classification. Synthetic tests cover continuous, dashed and dotted examples.

## OCR-to-line spatial evidence (phase 3, experimental)

For ordinary OCR tokens, the extractor now records up to five nearby detected line segments using image-space distance from the token-box center. Every relation is explicitly marked `spatial_candidate_only`; it is not a dimension-arrow association and does not assign a number to a physical edge, radius, thickness, or bend. Pixel distance is never converted to millimetres. Numeric OCR alternatives remain unverified. Synthetic tests cover near/far cases.

## Automatic layout proposals (phase 2, experimental)

When `--regions` is omitted, the extractor now proposes spatial groups from the page using connected components after a small dilation. These boxes are returned as `proposed_regions` and processed as `unclassified`. This is deliberately NOT projection/section classification: the tool does not decide front/side/section, does not infer scale or dimensions, and does not create CAD geometry. Review the proposed boxes before assigning a role or using them for detailed OCR. Synthetic tests cover separated drawing groups and verify that roles remain unclassified.

## Acceptance roadmap
1. Run baseline tests on synthetic geometry and clean OCR.
2. Obtain original private photo files for “Дно” and “Скоба”, annotate regions and dimension associations, and measure recognition recall and errors. Do not commit those drawings without permission.
3. Add automatic view classification, dimension-arrow association, physical bend tracing and independent topology checks. Hold out unseen drawings for evaluation.
4. Only after these gates are met, integrate evidence into the AI reading pipeline. Compare baseline model vs model + evidence on identical inputs, including failures.
5. Keep experimental branch separate from release signing and APK distribution.

No external AI calls, no credentials and no automatic project modification.

## Phase 1 development update — actual drawing trial

The section roles are opt-in and caller-selected; the algorithm never assumes a whole drawing is a section:
- `section`: long, orthogonal, paired outline strokes. A dominant band spacing and unambiguous open-chain graph are required. The excluded spacing candidates remain visible.
- `thin_broken_section`: a tightly isolated section with an explicitly declared break. Thick stroke fragments may be joined collinearly across a short gap; the gap does not encode physical length.
- `dimension_text`: an explicitly isolated numerical label. Optional `rotation` of 0, 90, 180 or 270 degrees. OCR runs grayscale, Otsu and adaptive-threshold variants on a temporary enlarged analysis copy; all alternatives are unverified.

Section output includes tentative bend count, ordered pixel polyline, image-direction turns, and virtual corners. These are evidence, NOT physical dimensions, CAD angles or authoritative bend counts. Neither automatic region selection nor attachment of dimension arrows is implemented. This heuristic was developed against two private samples; additional unseen samples are needed to establish generalization. No uploaded drawing bytes or identifying OCR text are committed.
