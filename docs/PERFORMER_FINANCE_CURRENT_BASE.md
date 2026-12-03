# Performer finance — current-base integration X (2026-12-03)

Issues #341 / #354 P11-09 / #439. Frozen source W: 2a4f90a779ae1187aa08b40801ed33f6019fbab7, historical merge base 6c7ac2c767700c1059065ab2613809a3f86d76be. Pinned main c2aae64e22ed281787a358e0f22e8b55a0aaa405 (#443 already merged). Original source branch is 92 ahead / 1196 behind main; do not merge it wholesale.

## Transfer proof
- 2fc23f244683da97749b326fbb9c794dfb305e1a transfers 55 absent paths by exact existing Git blob SHA onto pinned main.
- 3a23eccd1f7b761690e4519b559165a9c6e87874 composes four shared paths: e2e/performer-profile-20261124.mjs, server/src/app.ts, server/test/helpers.ts, web/src/screens/performerCabinet.tsx. Applying only the selected source changes to historical base reconstructs all four original source files exactly. Applying the same uniquely anchored changes to pinned main preserves all other current lines. All four resulting files read back exactly.
- Full recursive non-tree entries: 2201 -> 2256, 55 additions + 4 modifications, 2197 unrelated original entries unchanged, no deletions or unexpected changes. Compare pinned main: +3892/-4, 2 ahead / 0 behind before this document. Original branch and main untouched.

## Integration and blockers
- Preserved ordinary performer period-ledger routes and existing cabinet navigation; personal expense registrar still explicit opt-in (default off). Original 20261129_performer_expenses.sql is included in this branch's normal migration directory; it has NOT been executed. Review migration compatibility, retention, session and authorization before any rollout. Separate allocation schema in docs/sql remains inactive; allocation registrar remains unmounted.
- Expense export, direct and shared costs, versioned attribution, candidate reconciliation, evidence/status decoders and tests transferred. Verified reimbursement producer is still missing, no real payments or bank receipts claimed. The allocation capability is unavailable until an approved root mount and schema readiness.
- This is source transfer evidence, not compilation or functional acceptance. No test, CI, deployment or PR created. Existing finance browser scenario is preserved as authored; inspect fixtures and current contracts before test execution.
- Integration lead must compose the four shared changes with other current-base packages (#445, staff/fleet, Air/queues) rather than overwrite root/helpers/UI. Recheck latest main and run combined CI only after all planned source packages are assembled. Do not mark #341 or P11-09 complete before functional and policy acceptance.
