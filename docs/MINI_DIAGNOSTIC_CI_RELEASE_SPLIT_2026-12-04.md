# Independent Mini Diagnostic CI and release lanes — 2026-12-04

## Routing
- A nonempty Git diff exclusively inside mini-diagnostic/ runs Mini CI; main TrakSOS server/browser and web visual checks are skipped. The small stable `test` check waits for the exact Mini workflow and requires demo, visual-review, reference-export and bench-firmware to complete successfully. Skips are not Mini proof.
- All other or uncertain changes run full platform CI. PR comparison uses merge-base to head; pushes compare before to after. Cross-directory renames count both paths. Manual and nightly CI always run the full platform suite.
- Mini backend, shared entrypoints and dependencies trigger the Mini workflow too, in addition to full platform CI. The current backend is a shared server; changes there are NOT treated as isolated APK updates.
- Main Android and load checks keep their existing scoped triggers; pure Mini changes do not activate them.
- Full platform CI keeps every existing test; required check name `test` stays stable. Scope/proof helpers have regression tests. Verify repository rules/required check settings on GitHub (integration may not have administration access).

## Release
- Docker publishing requires the actual successful platform-full job (or legacy full test), not a green Mini-only gate; sandbox consumes only an actually published image. No new server restart or automatic deployment.
- Mini signed-candidate uses exact current main, routed CI gate and actual Mini workflow success; protected signing environment, existing package ID, signer, version and confirmation remain mandatory.
- Once the existing pilot API is deployed, an APK-only release can be published with deploy/publish-mini-pilot.py, independent from the main app Docker update. Verify current installed signer, increment versionCode, dry-run, then explicitly publish and verify HTTPS. No signing material or production access is changed here.
- The backend, DB migrations and web remain a common service. True separate backend deployment needs a separate architecture/migration decision and cannot be claimed from CI routing alone.
- Initial CI-split PR touches workflow/shared files and therefore intentionally runs full platform CI once. Test a future pure Mini PR/push to confirm routing and absence of image publication. Do not merge until required checks pass.
