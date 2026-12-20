# Android runtime preview — integration slice B

On the integration branch only, the Capacitor web root now ships an identical copy of the tested sheet core and drawing bridge. A regression checks byte equality against the canonical root modules to prevent drift.

The existing AI composer accepts the explicit experimental command:

**Построй CAD-предпросмотр по чертежу.**

Use a stored drawing, enabled agent, and Project or Auto context. The selected provider/model and existing cancellation/timeout handling are reused. This route sends the unchanged original image (with optional lossless crops from the existing helper) in one provider call with a strict candidate prompt. It does not send legacy commands, retry a failed paid request, or supply prior project geometry as drawing evidence. No new API settings, dependencies or permanent UI areas.

The current manual K, when intentionally selected, is retained; a saved calibration applies only to matching material, thickness and inside radius. Other bends use local reference estimates. Unknown material is explicitly not confirmed. A stale project/image/configuration, cancellation or invalid packet cannot produce a preview. The summary and fitted flat/folded previews appear in the existing chat, with no automatic application even in auto mode. Only one temporary preview is retained; the model is not serialized into the project or chat backup.

The ordinary "Построй проект по чертежу" command and button deliberately continue to use the previous geometry implementation until apply, undo, live 2D/3D and persistence are tested for the new model. The Android vision/OCR extraction is not connected yet; this path uses the selected model's reading of the image. It supports the serial parallel-axis sheet model, not general CAD.

Tests: node --test cad/sheet-core.test.cjs bridge/drawing-cad.test.cjs tests/*.test.cjs. The mobile browser smoke uses a synthetic notched/holed three-bend fixture and mock API only, and checks the unchanged original image, fitting, lack of automatic application, and session-only preview. Physical-device and live-model drawing tests remain pending. No signed APK, release or main-branch changes.
