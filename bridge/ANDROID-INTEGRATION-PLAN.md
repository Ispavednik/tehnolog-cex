# Android integration assessment — Slesar PRO 3.0

Status: **integration contract only; no Android runtime changes in this commit**.

Target working branch inspected: `work/compact-technocekh`.
Experimental vision/CAD branch: `work/slesar-pro-3-vision`.
The experimental branch must not be merged into the release branch or signed APK automatically.

## What the current Android app already has

The current `www/index.html` is a Capacitor WebView application with a substantial in-page state and action system:

- Existing project state includes `photoDataUrl`, `drawingUncertainty`, material, thickness, radius, K mode, calibration, segments, panel/plate geometry, face features, custom bends, and simulation state.
- The existing AI action allowlist includes `set_profile`, `set_sheet_params`, `set_dimensions`, `set_panel_flanges`, `set_face_features`, `set_custom_bends`, `set_material`, `load_k_calibration`, fold/simulation actions, and read-only inspection actions.
- Agent actions are validated against the active project and run against a temporary draft before apply. The current code has an explicit user apply action and undo snapshot.
- Drawing requests already originate from the existing photo and AI composer. Existing drawing uncertainty is part of project state and is exposed to the agent context.

This means the integration must extend the existing pipeline, not introduce a second AI panel, new provider settings, or a parallel project store.

## Compatibility gap

The experimental CAD kernel represents a general serial strip blank:

- explicit outer contour and independent closed holes;
- longitudinal and transverse coordinates in mm;
- multiple bend zones with per-bend radius, angle, direction and optional per-bend K;
- symbolic longitudinal anchors resolved after local bend allowance calculation;
- intermediate folded mesh with top, bottom and boundary surfaces.

The existing Android action schema does **not** currently accept this complete object. In particular, `set_custom_bends` only describes a sequence of straight lengths, angles and directions; it cannot carry an arbitrary outer contour, multiple closed cutouts, or per-bend radii/K. `set_face_features` describes face-local holes/slots, not arbitrary flat blank topology. Mapping a general blank into those legacy actions would silently discard information.

Therefore the bridge must not translate a general candidate into legacy actions unless a strict lossless compatibility check proves the geometry is representable.

## Required next implementation slice

1. Add a versioned, isolated project field, e.g. `cadDocumentV1`, containing only the validated CAD document. Do not replace or reinterpret existing project fields.
2. Add one new action, `set_cad_document`, whose schema accepts only a validated `slesar.cad-document/1` object. The action must reject unknown keys, stale image hashes, unresolved anchors, invalid K, unsupported topology, excessive geometry and non-finite coordinates.
3. Keep K application-owned. The AI may propose material, thickness, radii and geometry; it cannot choose the authoritative K. Resolve K from the existing calibration/material setup, with an explicit per-bend override only when the user has configured it.
4. Run the CAD kernel on a temporary project draft. Return preview geometry and a list of uncertain/missing dimensions. Never auto-apply.
5. Add a single confirmation path reusing the existing apply/undo controls. Preserve the original photo and prior project state. If the candidate is stale because the project/photo changed, refuse apply and request a new analysis.
6. Render the new CAD document in the existing 2D/3D view switcher. Do not add a separate permanent screen or duplicate 3D canvas.
7. Keep legacy profiles working unchanged. If a drawing cannot be represented by the new CAD document, leave the existing project untouched and show the reason.

## Acceptance tests before Android integration

- Legacy regression: all current profile, project persistence, AI action allowlist, apply/undo and simulation tests remain green.
- Schema: reject unknown fields, malformed paths, self-intersections, overlapping holes, out-of-range values and unresolved anchors.
- Provenance: distinguish drawing-derived, calculated and estimated dimensions; missing dimensions remain visible.
- Image identity: candidate and evidence SHA-256 must match the exact stored original photo.
- State isolation: validation/preview cannot write to project state, IndexedDB or local storage.
- Apply gate: only an explicit user confirmation can commit; undo restores the exact prior CAD document and legacy state.
- Rendering: compare 2D blank area and 3D fold states at 0%, intermediate and 100%; retain every cutout and bend interval.
- Device: test on a physical Android phone, including narrow viewport, rotate/reopen project, offline manual mode and app restart.
- Manufacturing disclaimer: simulation must not claim collision-free or machine-safe until actual punch/die geometry and full spatial collision tests exist.

## Explicit non-goals for this slice

No APK signing, release publication, default-branch changes, automatic PR merge, provider credential changes, or alteration of the user's existing projects. No claim of manufacturing validation.
