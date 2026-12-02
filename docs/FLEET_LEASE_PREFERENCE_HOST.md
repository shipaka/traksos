# P12-07 — existing-style reminder settings host (stage R)

Extends Q, #342/#355. The optional FleetLeasePreferenceHost connects the existing passive panel to the retained root client. It is not mounted in the shared application. The parent must explicitly enable the slot, retain the root client, and independently supply current grant and lifecycle invalidation. The host subscribes to presentation updates only; mount, remount and unmount do not dispatch network requests or dispose the root.

The client binds panel callbacks to the exact action and scope generation captured for the rendered view. Draft edits, read/write starts and settlements, scope changes and explicit invalidation obsolete earlier actions. Each callback rechecks live view status and eligibility including expiry. A stale save button must never confirm a later draft. Scope generation changes remount local panel input; the host checks its mounted client before handling callbacks.

The existing panel layout, copy and explicit save/reload controls are retained. The host is not an authorization source and does not guarantee same-value authority changes unless the parent signals invalidation. No new storage or automatic retries. Unsaved drafts can still be discarded on lifecycle invalidation or expiry; durable recovery and user warning policy remain open.

Six pure binding tests authored, not run or typechecked. Actual React/WebView mount, effect and event testing, parent capability wiring, approved design acceptance, backend deployment gates and combined CI remain. No shared app/API/CSS, active DDL, activation, merge or deployment.
