# Performer expense allocation storage — staged S

Issue #341 / #354 P11-09. Builds on R. Candidate only, not a production migration or enabled feature.

## Storage and command semantics
- The sole actual cost remains performer_expenses. Candidate child table stores immutable attribution revisions per owner and source expense; no ledger writes. A new revision replaces the analytical attribution, not the underlying cost.
- Save requires the expected current revision (0 for first), exact source amount/date, stable request UUID and all currently assigned target orders. Allocation arithmetic is reused from R and conserved to the minor unit. Cancellation is a new revision with no target amounts. No deletion of prior versions.
- Actor row lock follows the existing expense mutation lock order, then source row lock, then sorted target row share locks. A corrected or voided source ceases to have an effective allocation; the replacement expense does not inherit it automatically.
- Identical request replay returns a receipt for its historical revision while the source is still active, not a current-state assertion. Same request with different content or stale expected revision fails. A replay after source cancellation/correction is denied, rather than silently revived.
- History uses current owner scope, bounded descending revision cursor and current assignment masking. Deleted or reassigned target IDs are omitted from responses; amounts and weights remain visible. Stored historical target UUIDs intentionally are not foreign keys to orders; source deletion cascades child rows. Retention and historical target erasure require explicit policy review.
- Reimbursement is only an unconfirmed estimate, not payment proof, money movement, or a deduction. Receipt and history explicitly mark this. Existing finance totals and Q reconciliation unchanged.

## Release gate

Separate disabled-by-default registrar is not mounted. Candidate SQL lives in docs/sql, not active migrations. Before rollout: reconcile current main and #362/#445; approve weights, revision and historical lifecycle rules; review DB constraints, permissions, indexes, locking/deadlocks, source/target deletion and retention, session revocation and cache; run real PG/HTTP tests with concurrent saves, replay, correction/void and reassignment; implement actual UI save/history and analytical substitution of allocated shares for the unlinked source, including unavailable shares and zero-share handling. Never add child shares to overall expense totals.

Independent verified reimbursement evidence and existing payment/ledger reconciliation must precede any financial adjustment. Four mocked service scenarios authored, not executed or typechecked. No CI, main, VPS, active migration or production activation from this stage.
