# Slesar PRO 3.0 — Android integration checkpoint

## Branch and safety

- Android integration branch: `work/slesar-pro-3-android-integration`
- Android baseline: `work/compact-technocekh`
- Experimental source: `work/slesar-pro-3-vision`
- No merge to the baseline, default branch, release branch, APK signing, or publication is authorized by this checkpoint.

## Verified starting state

The Android baseline already contains the experimental CAD kernel and drawing bridge source files with the same blob contents as the vision branch:

- `cad/sheet-core.js`
- `cad/sheet-core.test.cjs`
- `bridge/drawing-cad.js`
- `bridge/drawing-cad.test.cjs`

However, `www/index.html` does not load or call these modules. The Android app still uses its legacy action model. Therefore the CAD work is present in the repository but is not yet an Android runtime feature.

## Integration contract

1. Keep the existing Capacitor/WebView app, AI composer, provider settings, project store, views, and apply/undo flow.
2. Keep the original drawing bytes unchanged. Compute the candidate digest from the exact stored original image, never a resized or recompressed preview.
3. Use the existing provider request exactly once. Do not add provider configuration, duplicate agent UI, paid retries, or a second project store.
4. Resolve K locally from the app's material/thickness/radius calibration. The model must not authoritatively set K.
5. Parse and prepare the candidate against a temporary draft only. Preserve provenance for drawing-derived, calculated, and estimated values, plus missing and unsupported features.
6. Reject stale project/image revisions. Do not auto-apply. Reuse the existing explicit confirmation and undo mechanisms.
7. Store the CAD document in a versioned optional field only after validation and persistence tests pass. Old projects must load unchanged.
8. Render the flat blank and folded mesh in the existing CAD area. Do not add another permanent viewport or agent panel.
9. Keep legacy profiles and actions unchanged. Do not silently flatten a general CAD blank into legacy `set_custom_bends` / `set_face_features` commands.
10. Do not claim manufacturing validation, collision-free operation, machine safety, strength, or certified DXF/STEP output.

## Implementation slices

### Slice A — isolated regression gate

Run the CAD core and bridge tests in CI on this integration branch. This is the only slice represented by the initial integration checkpoint.

### Slice B — runtime adapter

Add a small adapter loaded by the existing app. It must be dormant unless a drawing-build request is active and must expose no new UI. It will receive the existing image, provider completion function, local K resolver, cancellation signal, and current project identity.

### Slice C — preview/apply integration

The existing AI chat now exposes an explicit **Save CAD model to project** action for a current, conflict-free preview. The optional `sheetCadDocument` field stores the versioned source candidate, original-image digest, local K value(s), K provenance and compact independent evidence. On load, the document is rebuilt through the CAD validator; cached mesh/geometry is never trusted. Legacy projects without the field remain unchanged. The session-only undo token restores the exact previous CAD document and refuses to run after any project change. The stored model is displayed in the existing AI chat after reopening. The model is NOT mapped into legacy profile commands or claimed to be editable in the legacy sketch viewport yet.

The document lifecycle has dedicated tests for rebuild, schema/version rejection, image/K tampering, legacy compatibility and guarded exact undo. CI runs these alongside the CAD kernel, bridge, Android preview and browser rendering tests.

Remaining in Slice C: expose the saved model in a dedicated editable CAD workspace, add project-level replacement/deletion semantics and verify physical Android storage limits before treating this slice as complete.

### Slice D — rendering and persistence

Render the flat blank and fold states through the existing view controls. Add versioned optional persistence and export/import compatibility, with legacy regression tests.

### Slice E — physical-device acceptance

Test real Android installation, narrow screens, restart/reopen, large original drawings, cancellation, failure paths, and offline manual mode. Only then prepare a signed candidate APK.

## Acceptance rules

- All existing Android regression tests remain green.
- CAD core and bridge tests pass.
- No model-supplied K is accepted as authoritative.
- No pixel coordinate is interpreted as millimetres without an independent dimension scale.
- Unknown or estimated dimensions remain explicitly marked.
- Preview validation has no project/storage side effects.
- Only explicit user confirmation can commit a candidate.
- Undo restores the exact previous project.
