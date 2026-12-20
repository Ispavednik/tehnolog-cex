"""Experimental drawing evidence extractor. No CAD commands or inferred millimetres."""
from __future__ import annotations
import argparse
import itertools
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
    for row in csv.DictReader(io.StringIO(tsv), delimiter="\t", quoting=csv.QUOTE_NONE):
        value = (row.get("text") or "").strip()
        if not value or row.get("level", "5") != "5":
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
                                 "--psm", "11", "-c", "tessedit_create_tsv=1"], input=encoded, capture_output=True, timeout=60)
    except subprocess.TimeoutExpired:
        return {"status": "error", "reason": "OCR timeout", "tokens": []}
    if result.returncode:
        return {"status": "error", "reason": result.stderr.decode(errors="replace")[:500], "tokens": []}
    return {"status": "partial_languages" if selected != requested else "ok",
            "languages": selected, "tokens": parse_tokens(result.stdout.decode(errors="replace"), origin)}


def recognize_dimension(gray, origin, rotation=0):
    """Read an explicitly isolated dimension label with independent preprocessing.

    The whitelist belongs only to numeric-label regions, not technical notes.
    All alternative readings are retained even when they disagree.
    """
    if rotation not in (0,90,180,270):
        raise ValueError("Invalid dimension orientation")
    exe=shutil.which("tesseract")
    if not exe:
        return {"status":"unavailable","alternatives":[]}
    h,w=gray.shape
    if rotation:
        gray=cv2.rotate(gray,{90:cv2.ROTATE_90_CLOCKWISE,180:cv2.ROTATE_180,270:cv2.ROTATE_90_COUNTERCLOCKWISE}[rotation])
    base=cv2.resize(cv2.GaussianBlur(gray,(3,3),0),None,fx=4,fy=4,interpolation=cv2.INTER_CUBIC)
    images={"gray":base,
            "otsu":cv2.threshold(base,0,255,cv2.THRESH_BINARY+cv2.THRESH_OTSU)[1],
            "adaptive":cv2.adaptiveThreshold(base,255,cv2.ADAPTIVE_THRESH_GAUSSIAN_C,cv2.THRESH_BINARY,41,8)}
    readings=[]
    for method,im in images.items():
        im=cv2.copyMakeBorder(im,20,20,20,20,cv2.BORDER_CONSTANT,value=255)
        try:
            r=subprocess.run([exe,"stdin","stdout","-l","eng","--psm","7","-c",
                              "tessedit_char_whitelist=0123456789Rr.,Ø°"],
                             input=cv2.imencode(".png",im)[1].tobytes(),capture_output=True,timeout=15)
            if r.returncode:
                readings.append({"method":method,"error":"ocr_failed"})
                continue
            raw=r.stdout.decode(errors="replace").strip()
            m=re.fullmatch(r"([RrØ]?)(\d+(?:[.,]\d+)?)°?",raw)
            candidate=None
            if m:
                candidate={"kind":"radius" if m[1] in ("R","r") else "diameter" if m[1]=="Ø" else
                           "angle" if raw.endswith("°") else "number","value":float(m[2].replace(",","."))}
            readings.append({"method":method,"text":raw,"candidate":candidate})
        except subprocess.TimeoutExpired:
            readings.append({"method":method,"error":"timeout"})
    return {"status":"unverified","bbox":[origin[0],origin[1],w,h],"rotation":rotation,
            "alternatives":readings}



def relate_numeric_tokens(tokens, lines, max_distance_px=48):
    """Attach nearby line evidence to OCR tokens without assigning dimensions."""
    if not isinstance(max_distance_px, (int, float)) or max_distance_px <= 0:
        raise ValueError("Invalid pixel association threshold")
    output = []
    for token in tokens:
        item = dict(token)
        box = token.get("bbox")
        if not box or len(box) != 4:
            item["nearby_lines"] = []
            output.append(item)
            continue
        x, y, w, h = box
        cx, cy = x + w / 2, y + h / 2
        candidates = []
        for line_index, line in enumerate(lines):
            (x1, y1), (x2, y2) = line["start"], line["end"]
            dx, dy = x2-x1, y2-y1
            denom = dx*dx + dy*dy
            t = 0 if denom == 0 else max(0, min(1, ((cx-x1)*dx+(cy-y1)*dy)/denom))
            px, py = x1+t*dx, y1+t*dy
            distance = math.hypot(cx-px, cy-py)
            if distance <= max_distance_px:
                candidates.append({"line_index": line_index,
                                   "distance_px": round(distance, 2),
                                   "line_angle_deg": line.get("angle_deg"),
                                   "status": "spatial_candidate_only"})
        candidates.sort(key=lambda c: c["distance_px"])
        item["nearby_lines"] = candidates[:5]
        item["association_status"] = "unverified_spatial_candidates" if candidates else "no_nearby_line"
        output.append(item)
    return output



def stroke_pattern(mask, start, end, samples=120):
    """Describe raster continuity along a candidate segment; not semantic line type."""
    if not isinstance(samples, int) or samples < 20 or samples > 1000:
        raise ValueError("Invalid stroke sample count")
    h, w = mask.shape
    x1, y1 = start
    x2, y2 = end
    segment_length = math.hypot(x2-x1, y2-y1)
    effective_samples = min(1000, max(samples, int(math.ceil(segment_length * 1.5)) + 1))
    values = []
    for i in range(effective_samples):
        t = i / max(1, effective_samples - 1)
        x = int(round(x1 + (x2-x1)*t))
        y = int(round(y1 + (y2-y1)*t))
        x0, xh = max(0, x-1), min(w, x+2)
        y0, yh = max(0, y-1), min(h, y+2)
        values.append(bool(np.any(mask[y0:yh, x0:xh] > 0)))
    runs = []
    begin = None
    for i, present in enumerate(values + [False]):
        if present and begin is None:
            begin = i
        elif not present and begin is not None:
            runs.append([begin, i-1])
            begin = None
    coverage = sum(values) / len(values)
    gaps = [runs[i+1][0]-runs[i][1]-1 for i in range(len(runs)-1)]
    run_lengths = [b-a+1 for a,b in runs]
    median_run = float(np.median(run_lengths)) if run_lengths else 0.0
    median_gap = float(np.median(gaps)) if gaps else 0.0
    # Convert sample counts into image-space lengths before applying raster
    # heuristics. Changing sampling density must not change the unit of measure.
    sample_step_px = segment_length / (effective_samples - 1)
    median_run_px = median_run * sample_step_px
    median_gap_px = median_gap * sample_step_px
    if coverage >= .82 and len(runs) <= 2:
        candidate = "continuous"
    elif len(runs) >= 5 and median_gap >= 1:
        # Classify repeated short marks by their run length, not total ink coverage:
        # thick raster strokes can have high coverage even when clearly dashed.
        # Small dots are widened by the 3x3 neighborhood; six image pixels
        # allow for that raster footprint. This is not a drafting-standard class.
        candidate = "dotted" if median_run_px <= 6.0 else "dashed"
    elif len(runs) >= 2 and gaps:
        candidate = "interrupted"
    else:
        candidate = "uncertain"
    return {"pattern_candidate": candidate,
            "ink_coverage": round(coverage, 3),
            "visible_runs": len(runs),
            "median_run_samples": round(median_run, 2),
            "median_gap_samples": round(median_gap, 2) if gaps else None,
            "median_run_px": round(median_run_px, 2),
            "median_gap_px": round(median_gap_px, 2) if gaps else None,
            "status": "raster_style_evidence_only"}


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
                      "angle_deg": round(math.degrees(math.atan2(y2-y1, x2-x1)) % 180, 2),
                      "stroke_evidence": stroke_pattern(mask, (x1,y1), (x2,y2))})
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



def propose_regions(gray, max_regions=12):
    """Propose spatial drawing-content groups without assigning engineering roles."""
    if gray is None or gray.ndim != 2 or gray.size == 0:
        raise ValueError("Expected a non-empty grayscale image")
    if not isinstance(max_regions, int) or not 1 <= max_regions <= 32:
        raise ValueError("Invalid region limit")
    h, w = gray.shape
    mask = ink_mask(gray)
    kx = max(9, min(61, round(w * .012)))
    ky = max(7, min(41, round(h * .012)))
    kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (kx, ky))
    grouped = cv2.dilate(mask, kernel, iterations=1)
    count, labels, stats, _ = cv2.connectedComponentsWithStats(grouped, 8)
    min_area = max(80, round(w * h * .00035))
    boxes = []
    for x, y, bw, bh, area in stats[1:]:
        if area < min_area or bw < max(24, round(w * .035)) or bh < max(18, round(h * .025)):
            continue
        mx, my = max(4, round(w * .008)), max(4, round(h * .008))
        x0, y0 = max(0, x-mx), max(0, y-my)
        x1, y1 = min(w, x+bw+mx), min(h, y+bh+my)
        boxes.append([x0, y0, x1-x0, y1-y0])
    merged = []
    for x, y, bw, bh in sorted(boxes, key=lambda b: (b[1], b[0])):
        match = next((i for i, (a,b,c,d) in enumerate(merged)
                      if x <= a+c and a <= x+bw and y <= b+d and b <= y+bh), None)
        if match is None:
            merged.append([x,y,bw,bh])
        else:
            a,b,c,d = merged[match]
            nx, ny = min(a,x), min(b,y)
            merged[match] = [nx,ny,max(a+c,x+bw)-nx,max(b+d,y+bh)-ny]
    merged.sort(key=lambda b: (b[1], b[0]))
    return [{"id": "layout_%02d" % i, "role": "unclassified",
             "bbox": box, "status": "candidate_region"}
            for i, box in enumerate(merged[:max_regions], 1)]


def paired_section_trace(gray, origin):
    """Conservative candidate for separated, long, orthogonal double-edge sections.

    Not an automatic view classifier or proof of bend count. Short legs, thin
    sections, break lines and oblique legs can be missed. Pixel evidence only.
    """
    h, w = gray.shape
    scale = min(h, w)
    _, dark = cv2.threshold(cv2.GaussianBlur(gray, (3,3), 0), 0, 255,
                            cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
    stroke = max(2, min(5, round(scale * .01)))
    dark = cv2.morphologyEx(dark, cv2.MORPH_OPEN, np.ones((stroke, stroke), np.uint8))
    run = max(12, round(scale * .053))
    pairs = []
    for axis in ("h", "v"):
        kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (run,1) if axis=="h" else (1,run))
        opened = cv2.morphologyEx(dark, cv2.MORPH_OPEN, kernel)
        _, _, stats, _ = cv2.connectedComponentsWithStats(opened)
        bands = []
        for x,y,bw,bh,area in stats[1:]:
            long, short = (bw,bh) if axis=="h" else (bh,bw)
            if long < run or long < 3*short or area/long < max(2, stroke*.85):
                continue
            start, perp = (x+origin[0], y+origin[1]+bh/2) if axis=="h" else (y+origin[1], x+origin[0]+bw/2)
            bands.append((float(start),float(start+long),float(perp)))
        # Cap combinatorics; crowded drawings are unresolved rather than guessed.
        if len(bands)>250:
            return {"status":"unresolved", "reason":"too_many_stroke_bands","pairs":[]}
        for a,b in itertools.combinations(bands,2):
            start,end=max(a[0],b[0]),min(a[1],b[1])
            gap=abs(a[2]-b[2])
            if (max(2*stroke, scale*.025) <= gap <= scale*.10 and
                    end-start >= max(run, scale*.18) and
                    (end-start)/min(a[1]-a[0],b[1]-b[0]) >= .6):
                pairs.append({"axis":axis,"start":start,"end":end,
                              "perpendicular":(a[2]+b[2])/2,"gap_px":gap})
    result={"status":"unresolved", "pairs":pairs, "candidate_bends":None,
            "limitation":"Long orthogonal paired strokes only; not a verified physical bend count."}
    if not 2<=len(pairs)<=12:
        return result
    # A nominal sheet thickness should give a dominant parallel-edge spacing.
    # Preserve discarded candidates for inspection; never force a count.
    groups={tuple(i for i,p in enumerate(pairs) if g<=p["gap_px"]<=g*1.35)
            for g in (p["gap_px"] for p in pairs)}
    strongest=max(map(len,groups))
    winners=[group for group in groups if len(group)==strongest]
    if len(winners)!=1 or strongest < max(2, math.ceil(.75*len(pairs))):
        return result
    selected=winners[0]
    result["excluded_spacing_pairs"]=[p for i,p in enumerate(pairs) if i not in selected]
    pairs=[pairs[i] for i in selected]
    result["pairs"]=pairs
    return connect_section_chain(pairs,result,2.6)


def connect_section_chain(pairs,result,join_factor,inside_factor=.4):
    graph=[[] for _ in pairs]
    joins={}
    for i,j in itertools.combinations(range(len(pairs)),2):
        a,b=pairs[i],pairs[j]
        if a["axis"]==b["axis"]:
            continue
        horizontal, vertical=(a,b) if a["axis"]=="h" else (b,a)
        x,y=vertical["perpendicular"],horizontal["perpendicular"]
        def endpoint(p,v):
            d=[abs(v-p["start"]),abs(v-p["end"])]
            side=int(d[1]<d[0])
            return side,d[side]
        hs,hd=endpoint(horizontal,x)
        vs,vd=endpoint(vertical,y)
        if (hd <= horizontal["gap_px"]*join_factor and vd <= vertical["gap_px"]*join_factor and
                not horizontal["start"]+horizontal["gap_px"]*inside_factor < x < horizontal["end"]-horizontal["gap_px"]*inside_factor and
                not vertical["start"]+vertical["gap_px"]*inside_factor < y < vertical["end"]-vertical["gap_px"]*inside_factor):
            si,sj=(hs,vs) if a["axis"]=="h" else (vs,hs)
            graph[i].append((j,si));graph[j].append((i,sj))
            joins[frozenset((i,j))]=[x,y]
    ends=[i for i,g in enumerate(graph) if len(g)==1]
    if len(ends)!=2 or any(len(g) not in (1,2) or len({side for _,side in g})!=len(g) for g in graph):
        return result
    order=[]; previous=None; current=ends[0]
    while current is not None and current not in order:
        order.append(current)
        nxt=[j for j,_ in graph[current] if j!=previous]
        previous,current=current,nxt[0] if nxt else None
    if len(order)!=len(pairs):
        return result
    def free_endpoint(i):
        p=pairs[i]
        side=1-graph[i][0][1]
        along=p["start"] if side==0 else p["end"]
        return [along,p["perpendicular"]] if p["axis"]=="h" else [p["perpendicular"],along]
    corners=[joins[frozenset((a,b))] for a,b in zip(order,order[1:])]
    polyline=[free_endpoint(order[0]),*corners,free_endpoint(order[-1])]
    turns=[]
    for a,b,c in zip(polyline,polyline[1:],polyline[2:]):
        u=(b[0]-a[0],b[1]-a[1]);v=(c[0]-b[0],c[1]-b[1])
        if min(math.hypot(*u),math.hypot(*v))<1:
            return result
        cross=u[0]*v[1]-u[1]*v[0]
        turns.append("clockwise_in_image" if cross>0 else "counterclockwise_in_image")
    result.update(status="candidate_open_chain",candidate_bends=len(order)-1,
                  ordered_pairs=order,virtual_corners=corners,
                  candidate_polyline_px=polyline,turns_in_image=turns)
    return result



def thin_broken_section_trace(gray, origin):
    """Candidate trace from thick strokes inside a caller-isolated thin section.

    Role must explicitly indicate a broken section. A merged collinear gap
    represents a visually shortened view, not a measured physical length.
    """
    h,w=gray.shape
    scale=min(h,w)
    _,dark=cv2.threshold(cv2.GaussianBlur(gray,(3,3),0),0,255,
                         cv2.THRESH_BINARY_INV+cv2.THRESH_OTSU)
    stroke=max(2,min(5,round(scale*.024)))
    dark=cv2.morphologyEx(dark,cv2.MORPH_OPEN,np.ones((stroke,stroke),np.uint8))
    run=max(12,round(scale*.10))
    bands=[]
    for axis in ("h","v"):
        kernel=cv2.getStructuringElement(cv2.MORPH_RECT,(run,1) if axis=="h" else (1,run))
        opened=cv2.morphologyEx(dark,cv2.MORPH_OPEN,kernel)
        _,_,stats,_=cv2.connectedComponentsWithStats(opened)
        for x,y,bw,bh,area in stats[1:]:
            long,short=(bw,bh) if axis=="h" else (bh,bw)
            if long<run or long<3*short or area/long<stroke:
                continue
            start,perp=(x+origin[0],y+origin[1]+bh/2) if axis=="h" else (y+origin[1],x+origin[0]+bw/2)
            bands.append({"axis":axis,"start":float(start),"end":float(start+long),
                          "perpendicular":float(perp),"gap_px":float(area/long)})
    result={"status":"unresolved","pairs":[],"candidate_bends":None,
            "limitation":"Caller-selected thin broken section; stroke continuity candidate only. gap_px is stroke-width proxy; lengths not physical."}
    if not bands or len(bands)>60:
        return result
    max_stroke=max(p["gap_px"] for p in bands)
    selected=[p.copy() for p in bands if p["gap_px"]>=max_stroke*.65]
    result["excluded_thin_strokes"]=[p for p in bands if p["gap_px"]<max_stroke*.65]
    merges=[]
    # Merge only collinear fragments of a region explicitly declared broken.
    changed=True
    while changed:
        changed=False
        for i,j in itertools.combinations(range(len(selected)),2):
            a,b=selected[i],selected[j]
            if a["axis"]!=b["axis"] or abs(a["perpendicular"]-b["perpendicular"])>max_stroke*.5:
                continue
            gap=max(a["start"],b["start"])-min(a["end"],b["end"])
            if gap>max_stroke*4:
                continue
            merges.append({"fragments":[a,b],"gap_px":max(0,gap)})
            merged={"axis":a["axis"],"start":min(a["start"],b["start"]),
                    "end":max(a["end"],b["end"]),"perpendicular":(a["perpendicular"]+b["perpendicular"])/2,
                    "gap_px":(a["gap_px"]+b["gap_px"])/2}
            selected=[v for k,v in enumerate(selected) if k not in (i,j)]+[merged]
            changed=True
            break
    result["pairs"]=selected
    result["collinear_merges"]=merges
    if not 2<=len(selected)<=12:
        return result
    return connect_section_chain(selected,result,2.6,.9)


def extract(path, regions=None, languages="rus+eng", ocr=True):
    image, digest = load_original(path)
    h, w = image.shape
    auto_regions = regions is None
    regions = propose_regions(image) if auto_regions else regions
    regions = regions or [{"id": "sheet", "role": "unclassified", "bbox": [0,0,w,h]}]
    results = []
    ids = set()
    for region in regions:
        x, y, rw, rh = region["bbox"]
        if (not all(isinstance(v, int) and not isinstance(v, bool) for v in (x,y,rw,rh)) or
                min(x,y)<0 or min(rw,rh)<(8 if region["role"]=="dimension_text" else 32) or x+rw>w or y+rh>h or region["id"] in ids):
            raise ValueError("Invalid or duplicate region")
        ids.add(region["id"])
        crop = image[y:y+rh,x:x+rw]
        evidence_geometry = geometry(ink_mask(crop), (x,y))
        evidence_ocr = (recognize_dimension(crop,(x,y),region.get("rotation",0)) if region["role"]=="dimension_text" else recognize(crop,languages,(x,y))) if ocr else {"status":"disabled","tokens":[]}
        if evidence_ocr.get("tokens"):
            evidence_ocr["tokens"] = relate_numeric_tokens(evidence_ocr["tokens"], evidence_geometry["lines"])
        results.append({"id": region["id"], "role": region["role"], "bbox": [x,y,rw,rh],
                        "geometry": evidence_geometry, "ocr": evidence_ocr,
                        **({"section_trace":paired_section_trace(crop,(x,y))} if region["role"]=="section" else
                           {"section_trace":thin_broken_section_trace(crop,(x,y))} if region["role"]=="thin_broken_section" else {})})
    return {"schema": "slesar.drawing-evidence/1", "image": {"sha256": digest,"width_px":w,"height_px":h},
            "regions": results, "proposed_regions": regions if auto_regions else [], "status": "evidence_only", "bend_count": None,
            "limitations": ["Proposed regions are spatial groups only; projection and section roles are not classified.",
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

