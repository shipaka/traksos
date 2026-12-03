# Performer allocation workspace — staged U

Issue #341 / #354 P11-09. Builds on T. Existing optional expense workspace, no production activation.

- Candidate allocation registrar adds live actor capability with a candidate-table presence check. Explicit server registration is still required; table presence does not establish migration integrity or policy readiness.
- Existing expense panel checks the exact capability before exposing version save/history or switching to allocated reconciliation. Failed or absent capability keeps the ordinary report and preview.
- A validated preview is required before save. Load current history revision, display it, request explicit confirmation, bind command to original amount/date, target weights and current revision. Backend still rechecks source, version and assignment under locks.
- Save and cancellation share one pending command owner in the existing workspace. Retain the same request UUID and payload within the tab across remount, explicit retry only, reject another role scope and clear on token change. Confirm only exact revision receipt; refresh history and totals. No persistent browser storage of personal costs.
- Original expense edits/voids and allocation commands are mutually fenced in the mounted workspace; database locks remain authoritative. After page reload or indeterminate terminal rejection, review current history. Durable recovery and definitive rejection handling remain release gates.
- Allocated report explicitly distinguishes original expenses from positive attribution rows. Reimbursement stays unconfirmed, with no ledger posting or claim of payment; independent canonical settlement evidence is required.

## Integration gates

Candidate registrar not mounted in app root; candidate DDL not active. Reconcile current main and #362/#445, agree schema readiness and session/role revocation, actual PG/HTTP and browser/APK acceptance, canonical order labels, privacy/retention, query plans, command ingress limits and definitive error recovery. Four pure command cases authored only, not executed or typechecked. No CI, main, VPS or production changes.
