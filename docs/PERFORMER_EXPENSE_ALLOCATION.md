# Performer expense allocation — staged R

Issue #341 / #354 P11-09. Builds on Q. The existing active unlinked personal expense is the sole cost source; allocation is a non-persistent calculation, never a new ledger or expense entry.

- Choose 2–20 currently assigned orders via existing Moscow-period order selector. Explicit integer weights 1–10000; equal weights divide equally. Largest-remainder allocation in exact minor units with stable UUID tie-break conserves the original total, including when a share rounds to zero.
- Server checks live actor, existing active unlinked expense and all current target assignments in a single read. Expected source amount/date are a stale-input fence. No foreign metadata returned.
- Purpose (shared cost or tool) labels this preview only; not a new stored expense category or depreciation policy. Estimated reimbursement is optional, bounded to the original cost, and explicitly unconfirmed. Neither posted earnings nor expenses are adjusted.
- Existing optional expense workspace includes an expandable calculator, pagination, draft validation, response arithmetic verification and session/mutation invalidation. The preview is never saved and has no confirm-payment action.
- No changes to canonical expense totals, reconciliation Q, accounting, tariffs, production flags or active DDL. Existing ON DELETE SET NULL can erase historical assignment distinctions; the calculator cannot reconstruct that history.

## Next integration and release gates

Owner approval of allocation and reimbursement rules; canonical order labels; persistent versioned attribution child relation to existing expense, atomic replacement/correction/void semantics, exact remainder policy, historical scope on reassignment and deletion, separate verified reimbursement evidence reconciled with existing ledger to avoid double counting, and cross-period attribution. Any saved allocation must replace the analytical unlinked bucket contribution, never add to the source expense total.

Six pure/mock scenarios authored only, not run or typechecked. Real PG/HTTP tests, Web/APK acceptance, authorization at response delivery, rate/body limits, retention and deletion policy, current-base reconciliation with #362/#445 and exact combined CI remain. Default-off existing feature, no main/VPS/PR/manual CI changes.
