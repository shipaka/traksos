# Performer allocation recovery — stage Z

Issues #341/#354/#439. Successor to Y f5a46bed46dfa70039a32177e3cbffa09cde4019. Frozen current-base X is not changed.

## Recovery contract

- POST /api/performer/expenses/allocation-recovery accepts the exact original save/cancel command. It is read-only despite POST: the full command is not placed in query parameters or URLs. Existing pilot gate, current bearer/session and actor lock, explicit independent recovery policy and final session recheck apply.
- Find the immutable version by actor and request ID, validate exact normalized command, revision and original allocation shares. An exact historic receipt remains available after source void/correction or target reassignment, without exposing historical target identifiers. Write replay also checks the immutable receipt before requiring an active source.
- A different command occupying the same request ID returns request_conflict without disclosing the stored command. A permanently voided own source or strictly newer revision is a terminal fence; no mutation can later apply that old expected revision. Missing/foreign/purged sources and no recorded receipt with unchanged revision remain unknown. No forced abandon, no automatic retry.
- The client binds every recovery response to the original request ID, expense, expected revision, action and exact receipt. Unknown/malformed/error responses retain the pending same-tab command. Explicit check does not write. Terminal status clears the command and refreshes the report; a new action requires a new calculation and user confirmation. No localStorage/sessionStorage, no recovery across full reload or account/token change; after reload inspect history before issuing another command.
- Five synthetic cases authored (historic replay, request collision, terminal/unknown fences, revoked actor, pending command lifecycle). Not run or typechecked. Need real PG concurrency/revocation/expiry races, durable recovery policy if approved, ingress limits, browser/APK and combined CI. No active DDL, actual reimbursement, commission/ledger change, production activation, main/PR/VPS/manual CI.
