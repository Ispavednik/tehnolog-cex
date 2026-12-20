# Android runtime preview — integration slice B

On the integration branch only, the Capacitor web root now ships an identical copy of the tested sheet core and drawing bridge. A regression checks byte equality against the canonical root modules to prevent drift.

The existing AI composer accepts the explicit experimental command:

**Построй CAD-предпросмотр по чертежу.**

Use a stored drawing, enabled agent, and Project or Auto context. The selected provider/model and existing cancellation/timeout handling are reused. This route sends the unchanged original image (with optional lossless crops from the existing helper) in one provider call with a strict candidate prompt. It does not send legacy commands, retry a failed paid request, or supply prior project geometry as drawing evidence. No new API settings, dependencies or permanent UI areas.

The current manual K, when intentionally selected, is retained; a saved calibration applies only to matching material, thickness and inside radius. Other bends use local reference estimates. Unknown material is explicitly not confirmed. A stale project/image/configuration, cancellation or invalid packet cannot produce a preview. The summary and fitted flat/folded previews appear in the existing chat, with no automatic application even in auto mode. Only one temporary preview is retained; the model is not serialized into the project or chat backup.

The ordinary "Построй проект по чертежу" command and button deliberately continue to use the previous geometry implementation until apply, undo, live 2D/3D and persistence are tested for the new model. The Android vision/OCR extraction is not connected yet; this path uses the selected model's reading of the image. It supports the serial parallel-axis sheet model, not general CAD.

Tests: node --test cad/sheet-core.test.cjs bridge/drawing-cad.test.cjs tests/*.test.cjs. The mobile browser smoke uses a synthetic notched/holed three-bend fixture and mock API only, and checks the unchanged original image, fitting, lack of automatic application, and session-only preview. Physical-device and live-model drawing tests remain pending. No signed APK, release or main-branch changes.


## Integration slice C — versioned save and guarded undo

The explicit CAD preview can now be saved to the current project from the existing AI chat. The save action is available only while the preview still matches the current project and original drawing, has no independently detected bend-topology conflict, and fits the preview complexity limits. It does not run automatically, including when the AI agent is configured for auto mode.

Saved data is stored in the optional `sheetCadDocument` project field with schema `slesar.android-cad-document/1`. It contains the validated source candidate, original-image SHA-256, locally resolved K factor(s), K source and compact evidence. Restore rebuilds the geometry through the validator instead of trusting a cached mesh. Projects created before this field existed continue to load with no CAD document.

The session-only undo record restores the exact previous document and is rejected if the project changes after save. After reopening, a valid saved model is rebuilt and shown in the existing AI chat. It is not yet wired into the legacy sketch editor, legacy profile/action commands, machine simulation, or production export. No manufacturing verification is implied.

CI covers the lifecycle module and existing Android preview/browser regressions. Physical-device persistence, memory/large-mesh behavior, and editable main-workspace integration remain pending.


## Fold-progress control

Both temporary and saved CAD previews expose a fold-progress slider in the existing AI chat. The slider rebuilds the mesh from the validated bend fractions (0–100%) instead of transforming a static screenshot. Every bend currently follows the same progress fraction; per-bend sequencing and machine kinematics are deliberately not implied. Values outside the allowed range or a fraction count that does not match the bend count are rejected by the renderer.

The latest integration CI run completed successfully: 59 Node tests passed, 0 failed; the Android preview, CAD render and original-drawing browser checks all passed. This remains browser/CI validation, not physical-device acceptance.
