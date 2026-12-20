"""Experimental drawing evidence extractor. No CAD commands or inferred millimetres."""
from __future__ import annotations
import argparse
import hashlib
import json
import math
from pathlib import Path
import re
import shutil
import subprocess
import csv
import io

import cv2
import numpy as np


def load_original(path):
    raw = Path(path).read_bytes()
    image = cv2.imdecode(np.frombuffer(raw, np.uint8), cv2.IMREAD_GRAYSCALE)
    if image is None or image.size == 0:
        raise ValueError("Cannot decode drawing")
    return image, hashlib.sha256(raw).hexdigest()


def ink_mask(gray):
    # Working copy only; original file is never resized or rewritten.
    smooth = cv2.GaussianBlur(gray, (3, 3), 0)
    return cv2.adaptiveThreshold(smooth, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C,
                                 cv2.THRESH_BINARY_INV, 31, 12)


def parse_tokens(tsv, origin=(0, 0)):
    out = []
    for row in csv.DictReader(io.StringIO(tsv), delimiter="\t"):
        value = (row.get("text") or "").strip()
        if not value:
            continue
        try:
            confidence = float(row["conf"])
            x, y, w, h = (int(row[k]) for k in ("left", "top", "width", "height"))
        except (ValueError, TypeError, KeyError):
            continue
        if not math.isfinite(confidence) or confidence < 0:
            continue
        candidate = None
        m = re.fullmatch(r"([RrРрØø⌀ФфDdДд]?)(\d+(?:[.,]\d+)?)°?", value)
        if m:
            prefix = m.group(1)
            candidate = {"kind": "radius" if prefix in ("R","r","Р","р") else
                         "diameter" if prefix in ("Ø","ø","⌀","Ф","ф","D","d","Д","д") else
                         "angle" if value.endswith("°") else "number",
                         "value": float(m.group(2).replace(",", "."))}
        out.append({"text": value, "confidence": round(confidence, 2),
                    "bbox": [x + origin[0], y + origin[1], w, h],
                    "candidate": candidate, "status": "unverified"})
    return out


def recognize(gray, languages, origin):
    exe = shutil.which("tesseract")
    if not exe:
        return {"status": "unavailable", "reason": "tesseract executable not found", "tokens": []}
    data = subprocess.run([exe, "--list-langs"], capture_output=True, text=True, timeout=10)
    available = set(data.stdout.splitlines())
    requested = languages.split("+")
    selected = [x for x in requested if x in available]
    if not selected:
        return {"status": "unavailable", "reason": "requested OCR languages missing", "tokens": []}
    encoded = cv2.imencode(".png", gray)[1].tobytes()
    try:
        result = subprocess.run([exe, "stdin", "stdout", "-l", "+".join(selected),
                                 "--psm", "11", "tsv"], input=encoded, capture_output=True, timeout=60)
    except subprocess.TimeoutExpired:
        return {"status": "error", "reason": "OCR timeout", "tokens": []}
    if result.returncode:
        return {"status": "error", "reason": result.stderr.decode(errors="replace")[:500], "tokens": []}
    return {"status": "partial_languages" if selected != requested else "ok",
            "languages": selected, "tokens": parse_tokens(result.stdout.decode(errors="replace"), origin)}


def geometry(mask, origin):
    h, w = mask.shape
    scale = min(h, w)
    min_length = max(15, round(scale * .035))
    edges = cv2.Canny(mask, 50, 150)
    found = cv2.HoughLinesP(edges, 1, np.pi / 180, max(12, min_length // 2),
                            minLineLength=min_length, maxLineGap=max(3, round(scale * .007)))
    lines = []
    for a in ([] if found is None else found.reshape(-1, 4)):
        x1, y1, x2, y2 = map(int, a)
        length = math.hypot(x2-x1, y2-y1)
        lines.append({"start": [x1+origin[0], y1+origin[1]],
                      "end": [x2+origin[0], y2+origin[1]],
                      "length_px": round(length, 2),
                      "angle_deg": round(math.degrees(math.atan2(y2-y1, x2-x1)) % 180, 2)})
    lines.sort(key=lambda x: -x["length_px"])
    contours, hierarchy = cv2.findContours(mask, cv2.RETR_TREE, cv2.CHAIN_APPROX_SIMPLE)
    regions = []
    circles = []
    for i, c in enumerate(contours):
        area = abs(cv2.contourArea(c))
        perimeter = cv2.arcLength(c, True)
        if area < 30 or perimeter < 15:
            continue
        x, y, cw, ch = cv2.boundingRect(c)
        approx = cv2.approxPolyDP(c, max(1.0, perimeter * .005), True)
        regions.append({"id": i, "parent": int(hierarchy.reshape(-1,4)[i,3]), "bbox": [x+origin[0], y+origin[1], cw, ch],
                        "area_px2": round(area, 2),
                        "polygon": [[int(p[0])+origin[0], int(p[1])+origin[1]] for p in approx.reshape(-1,2)]})
        circularity = 4 * math.pi * area / perimeter ** 2
        if circularity >= .80 and .85 <= cw/ch <= 1.18 and min(cw,ch) >= 12:
            (cx, cy), r = cv2.minEnclosingCircle(c)
            circles.append({"center": [round(cx+origin[0], 2), round(cy+origin[1], 2)],
                            "radius_px": round(r, 2), "circularity": round(circularity, 3),
                            "status": "candidate_not_hole"})
    regions.sort(key=lambda x: -x["area_px2"])
    return {"lines": lines[:500], "contours": regions[:500], "circles": circles[:200],
            "truncated": len(lines)>500 or len(regions)>500 or len(circles)>200}


def extract(path, regions=None, languages="rus+eng", ocr=True):
    image, digest = load_original(path)
    h, w = image.shape
    regions = regions or [{"id": "sheet", "role": "unclassified", "bbox": [0,0,w,h]}]
    results = []
    ids = set()
    for region in regions:
        x, y, rw, rh = region["bbox"]
        if (not all(isinstance(v, int) and not isinstance(v, bool) for v in (x,y,rw,rh)) or
                min(x,y)<0 or min(rw,rh)<32 or x+rw>w or y+rh>h or region["id"] in ids):
            raise ValueError("Invalid or duplicate region")
        ids.add(region["id"])
        crop = image[y:y+rh,x:x+rw]
        results.append({"id": region["id"], "role": region["role"], "bbox": [x,y,rw,rh],
                        "geometry": geometry(ink_mask(crop), (x,y)),
                        "ocr": recognize(crop,languages,(x,y)) if ocr else {"status":"disabled","tokens":[]}})
    return {"schema": "slesar.drawing-evidence/1", "image": {"sha256": digest,"width_px":w,"height_px":h},
            "regions": results, "status": "evidence_only", "bend_count": None,
            "limitations": ["Regions are caller-labelled, not automatically identified.",
                            "Lines and contours may include dimension lines, hatching, text, and duplicate surfaces.",
                            "Pixel lengths are not physical dimensions. OCR candidates are unverified.",
                            "No geometry is executed; bend count and topology remain unresolved."]}


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("image")
    p.add_argument("--regions", help="JSON array of {id,role,bbox:[x,y,w,h]} for isolated views")
    p.add_argument("--languages", default="rus+eng")
    p.add_argument("--no-ocr", action="store_true")
    p.add_argument("--output", required=True)
    a = p.parse_args()
    data = extract(a.image, json.loads(Path(a.regions).read_text()) if a.regions else None,
                   a.languages, not a.no_ocr)
    if Path(a.output).resolve() == Path(a.image).resolve():
        p.error("Output must not overwrite the original image")
    Path(a.output).write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
