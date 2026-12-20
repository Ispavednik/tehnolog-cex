# Android integration assessment — Slesar PRO 3.0

Status: **standalone drawing/CAD bridge and browser preview exist; Android runtime integration is still pending.**

Target Android application branch inspected: `work/compact-technocekh`.
Experimental branch: `work/slesar-pro-3-vision`.
Do not merge experimental work into a release branch, sign an APK, or alter the user's installed app without the owner's acceptance.

## Verified existing Android architecture

The Android app is a Capacitor WebView application. Its current `www/index.html` contains the project state, drawing upload, AI composer, legacy action allowlist, preview/apply flow and undo snapshot.

Existing state includes the original drawing reference/data, `drawingUncertainty`, material, thickness, radius, K mode/calibration, profiles, dimensions, face features, custom bends and simulation state. Existing AI actions include `set_profile`, `set_sheet_params`, `set_dimensions`, `set_panel_flanges`, `set_face_features`, `set_custom_bends`, material/calibration, fold/simulation and read-only inspection actions.

The existing legacy actions cannot losslessly represent arbitrary outer blank contours, multiple closed cutouts and per-bend geometry. Do not flatten the new CAD model into legacy commands.

## Verified experimental components on `work/slesar-pro-3-vision`

- `cad/sheet-core.js`: dependency-free browser-compatible serial sheet-fold kernel.
- `bridge/drawing-cad.js`: candidate parser, symbolic anchor resolution, strict path compilation, local K injection, provenance accounting, image SHA-256 checks, independent section-evidence comparison and preview-only model preparation.
- `vision/drawing_vision.py`: pixel-space evidence extraction. It does not turn pixels into millimetres or produce executable CAD commands.
- `bridge/lab.html`: standalone browser laboratory, not the shipped Android interface.

The six CAD/bridge files and four `vision/` source/test/dependency/documentation files are now present in `work/compact-technocekh`. They remain isolated modules; the Android UI and live AI request flow have not yet been changed.

The bridge already uses the versioned candidate schema `slesar.sheet-candidate/1`; the earlier proposed `slesar.cad-document/1` and a second parallel bridge are not needed. The candidate does not supply K. K is resolved locally by the application-side resolver. Stale image hashes are rejected. Missing/estimated provenance is reported as uncertainty. Independent bend-count/topology conflicts remain preview conflicts. Automatic application and manufacturing validation are explicitly disabled.

## Remaining Android integration work

1. **Branch reconciliation:** compare the latest `work/compact-technocekh` Android app with `work/slesar-pro-3-vision`. Port only the required bridge/kernel files and integration hooks. Do not merge experimental vision prototypes wholesale.
2. **Original-image identity:** use the exact original image bytes already retained by the Android project. Compute SHA-256 from those bytes; do not hash a resized preview or recompressed image. Tie the request to the current project ID and image digest.
3. **Existing provider path:** call the existing AI provider/composer once, with the original image and compact untrusted evidence summary. Reuse the current provider URL, credentials, model selector, cancellation and error handling. Do not add another provider configuration or retry paid requests.
4. **Local K resolver:** adapt the app's current material/thickness/radius calibration to the bridge's resolver contract. The AI candidate must never choose K or overwrite the user's calibration.
5. **Temporary preview:** run candidate parsing and CAD preparation against a temporary draft. Store no candidate in project state during validation. Preserve field provenance, missing dimensions, unsupported features and independent vision conflicts.
6. **Explicit apply gate:** connect a validated preview to the app's existing confirmation/apply and undo mechanisms. Reject stale project/image revisions. Undo must restore the previous project exactly.
7. **Existing views:** render the new flat blank and folded mesh through the existing 2D/3D area and controls. Do not add a second permanent agent panel, project store or 3D viewport.
8. **Persistence:** add a versioned optional project field only after preview/apply tests pass. Old projects without the field must load unchanged. Export/import must preserve the CAD document and source hash.
9. **Device acceptance:** test physical Android installation, narrow viewport, app restart, project reopen, offline manual mode, large drawings, cancellation and failure paths. Do not publish an APK until these tests pass.

## Acceptance gates

- Existing 2.x profile, calculation, AI composer, project persistence, apply/undo and simulation regression stays green.
- CAD core and drawing bridge tests pass, including stale hash, malformed path, self-intersection, overlapping holes, invalid dimensions, untrusted candidate fields and incompatible flat length.
- Browser preview passes at phone width with no horizontal overflow and renders both flat and folded states.
- Evidence remains explicitly unverified; no image pixel coordinate is interpreted as millimetres.
- K and thickness authority remains local to the app; only user-configured calibration can affect K.
- Candidate application requires a fresh explicit user confirmation. No auto-apply.
- No claims of machine collision-free operation, press-brake safety, strength, DXF/STEP certification or manufacturing validation.

## Current limits

The CAD kernel supports a serial strip with parallel bend axes. It is not a general sheet-metal CAD system. Meshes are tessellated, not certified analytic/watertight solids. It does not validate tooling collisions, machine capacity, strength or manufacturing feasibility. Vision region selection and dimension association are not fully automatic.

## Explicit non-goals

No default-branch change, merge, release signing, APK publication, credential change, user project mutation or removal of existing app functionality without owner acceptance.
