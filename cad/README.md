# Slesar PRO — serial sheet-fold laboratory

A standalone browser-compatible JavaScript kernel (no npm dependencies at runtime).
It is **not** yet deployed in the Android APK. The existing 2.x app is unchanged.

## Contract

- Flat coordinates: `u` longitudinal, `v` transverse, millimetres.
- A single closed simple outer ring (implicit closure) permits varying width,
  concave shapes, and open slots as notches in the outer ring.
- Closed holes/slots are separate interior rings. They may cross bend zones.
  Circle and arc helpers generate tessellated curves; tolerance of an arc is
  a maximum sagitta in its planar input, not a tolerance for the entire model.
- A serial strip model: straight tangent lengths plus ordered parallel bend
  zones. Each bend has its own radius, angle and direction.
- Bend allowance = angle(rad) × (inside radius + K × thickness). K can be a local scalar or an ordered array (one value per bend, for differing radii or calibrated setups); 0…0.8 is accepted to preserve the existing app manual range.
- Bounding longitudinal extent must match the sum of tangents and allowances.
  A mismatch is rejected, not resolved by stretching the part.
- Flat geometry is decomposed into longitudinal strips at contour vertices,
  bend boundaries and intermediate arc samples. Material intervals are paired
  by even/odd crossing, so slots and holes are excluded.
- The same flat material coordinates map onto all intermediate folded states.
  Top, bottom and boundary walls are generated at the sheet's thickness.
- Bend lines report individual remaining material intervals, not a single
  line through a slot as if there were metal there.

```js
const CAD = require('./sheet-core.js'); // or window.SlesarSheetCore
const model = CAD.prepare({outer: [{u:0,v:0}, /* ... */], holes: []}, {
  thickness: 6, k: 0.4,
  straights: [25,25,58,30], // tangent-to-tangent lengths, illustrative
  bends: [{radius:12,angle:90,dir:1}, /* ... */]
});
const mesh = CAD.buildMesh(model, [0,0,0]); // each bend fraction in [0,1]
```

The test fixture resembles a complex three-bend part with a U-notch, rounded
width transitions and two circular holes. It is intentionally **not** an
exact reconstruction of any private source drawing. Its dimensions are synthetic
and test inputs are not evidence of actual drawing recognition.

## Limits / integration gates

- Parallel serial bends only, no arbitrary nonparallel branches or cylindrical
  forming. CAD coordinates must be determined independently first.
- Tessellated mesh, not an analytic solid or certified watertight manufacturing
  mesh. No tool or self-collision checking, DXF/STEP export, strength or
  manufacturing validation. Bend zone pieces use a mid-thickness arc model
  matching the existing app's partial-fold convention.
- Closed holes must not touch each other or the exterior; open slots must be
  represented in the exterior contour instead. Different flange radii supported.
- Mesh generation has input/complexity limits. Device frame rate is not measured.
- Tests check area, excluded material, vertex continuity, independent bend radii,
  wall attachment, rejection, and sampled arc tolerance. They do not verify
  real manufacturing feasibility.
- Future integration: add a versioned CAD command, validated parameters from
  drawing evidence, persist independent blank geometry, use existing view
  controls, and test on phone. Do not apply automatic drawing-derived commands
  until ambiguity and dimensions are reported separately.
