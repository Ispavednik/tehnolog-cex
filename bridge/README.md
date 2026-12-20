# Drawing-to-CAD bridge (experimental)
The bridge connects read-only vision evidence and an AI candidate to the independent
serial-sheet CAD kernel. It does not change Android workspace state or publish an APK.

## Flow

1. Compute SHA-256 of the original image bytes. Supply the Python vision evidence
   for exactly those bytes (optional; mismatch is rejected).
2. Generate a compact English instruction with section topology and OCR alternatives.
   Coordinates are pixels until explicitly mapped to real dimensions. The original
   image is passed unchanged and only once per request. Old model geometry is not
   supplied as drawing evidence.
3. The existing provider transport returns one JSON candidate. The app owns K:
   `resolveK({ material, thickness, radii })` returns `{k,kSource}`, not the model. K is a local scalar or one value per bend.
   Provider credentials remain outside this bridge. A failed provider call is
   propagated without an automatic retry or project change.
4. Validate the candidate with `buildCandidate` / `parseCandidate`. When K changes,
   symbolic longitudinal zone anchors follow the locally computed bend allowance,
   while absolute dimensions are not silently rescaled.
5. Compare independent *candidate* section count/directions with the model.
   Contradictions are labelled; recognizable, valid geometry remains a preview.
   Missing provenance and estimates are reported. Every result is unverified and
   **cannot auto-apply**. The host must separately implement a user-confirmed
   commit gate and manufacturing validation, neither of which exists here.
6. Render flat material + individual bend intervals and folded mesh. The same
   material coordinates retain cutouts through the fold.

Run `node --test bridge/drawing-cad.test.cjs` from repository root.
The separate dev-only `bridge/lab.html` can be served from the repository root
(e.g. `python -m http.server`) on localhost. Import original, optional evidence JSON
and one candidate JSON, then inspect 2D/3D. It does not send any files or API calls.

`requestCandidate` injects an existing provider `complete(request,{signal})` callback
and local K resolver; it is tested with mocked transport. The live commercial
model and Android adapter are not connected in this phase. On-device vision
deployment, automatic view selection, exact CAD curves and machine collision
validation are still open. The test fixture is synthetic; actual private
drawing trials are kept outside the public repository.
