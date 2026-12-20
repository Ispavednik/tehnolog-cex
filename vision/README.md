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
- Separate caller-selected regions prevent projections from being combined. Automatic region identification, text-to-dimension attachment, centerline/arc reconstruction and bend counting are **not implemented** in this baseline.
- A circle candidate is not necessarily a hole. Multiple contours may be the inner and outer boundaries of the same feature.
- Evidence does not contain executable agent commands. No pixel value is interpreted as millimetres.

## Acceptance roadmap
1. Run baseline tests on synthetic geometry and clean OCR.
2. Obtain original private photo files for “Дно” and “Скоба”, annotate regions and dimension associations, and measure recognition recall and errors. Do not commit those drawings without permission.
3. Add automatic view classification, dimension-arrow association, physical bend tracing and independent topology checks. Hold out unseen drawings for evaluation.
4. Only after these gates are met, integrate evidence into the AI reading pipeline. Compare baseline model vs model + evidence on identical inputs, including failures.
5. Keep experimental branch separate from release signing and APK distribution.

No external AI calls, no credentials and no automatic project modification.
