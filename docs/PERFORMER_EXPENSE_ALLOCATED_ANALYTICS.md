# Performer allocated reconciliation and history — staged T

Issue #341 / #354 P11-09. Builds on S. Candidate only, no active migration or production mount.

## Financial attribution
- The existing expense row is the only actual cost. In the separate allocated reconciliation route, select the latest version for each active unlinked source within its original Moscow expense-date period. Latest cancellation restores the original unlinked contribution. Voided or corrected sources are absent.
- Latest save substitutes positive target shares for the original row; zero shares remain in version history but not financial groups. Unavailable/deleted/reassigned targets are aggregated without identifiers. Direct linked expenses remain unchanged.
- Single SQL snapshot retains the existing actor gate and independent ledger grouping. Validate latest source amount/date, target uniqueness/count, nonnegative amounts, weights and conserved sum; compare aggregate amount to canonical source sum. Fail closed on integrity errors, not a partial report.
- Distinguish original expense count (actualExpenseEntries) from positive attribution rows (expenseEntries). Actual amount must equal period attribution total. Reimbursements remain estimates, never income or deductions. Existing ordinary Q route does not reference the candidate table and is unchanged in response.
- Existing period rule is source expense date, not allocation creation, order date, or depreciation schedule. Retrospective version changes affect current analytical views; no historic-as-of statement or tax accounting is claimed.

## Candidate UI
- Strict decoder for allocated totals and version history, including masked target IDs and exact share totals.
- Separate unmounted history component with explicit scope key and opt-in flag; loading, retry, version paging, current state, cancellation confirmation, identical command retry within mounted view. No automatic writes. On remount/reload check history before creating a new command.
- No save UI or allocated report host mounted yet. Existing preview and report remain ordinary. Parent must use actual server capability and lifecycle gate, not a client-only switch.

## Release gates
Five new mocked service/decoder scenarios authored, not run or typechecked. Actual PG/HTTP tests must verify latest replacement/cancel, source correction, source period, zero-share cases, deletion/reassignment, integrity failures and aggregate count semantics; inspect indexes/query plan and locks. Browser/APK scope revocation, stable save/retry lifecycle, version/history UI mounting, canonical order labels, actual reimbursement evidence and retention/erasure require approval. Reconcile current main and #362/#445 before combined CI. Candidate SQL remains outside active migrations; no main/VPS/PR/manual CI changes.
