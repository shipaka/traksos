# P12-07 — transaction-bound edit intent (stage N)

Extends M, related #342/#355. No new table, endpoint or shared mount. The HTTP registrar now requires verifyBound in addition to issue/resolve. This is a pure synchronous proof of the original MAC, expiry, exact session/scope/revision and explicit intent gate. It performs no database I/O.

The existing CAS writer calls the request-specific fence after acquiring canonical locks and checking current authority, before any mutation or conflict response. It checks the original expected revision again after validated mutation acknowledgement and final canonical authority check; denial throws inside the transaction so the write rolls back. The route also checks its own deployment gate at both points. Existing trusted direct service calls remain compatible without the optional fence; they are not authorized HTTP entrypoints. Do not mount another writer route without an equivalent mandatory fence.

The check cannot guarantee freshness at the exact database commit instant or after response delivery. A gate toggle or clock rollback into a previous validity window is not a permanent revocation mechanism. The proof is not a one-shot command receipt and never replaces canonical locks or the revision CAS. Stale token resolution is denied; refresh is required, never automatic retry.

Five additional synthetic HTTP scenarios (including real M adapter with mocked database transactions) authored but not executed or typechecked. Before activation: real PostgreSQL rollback and concurrency checks, canonical authority/epoch contract, key provisioning and clock policy, actual deployment/budget gates, browser/Android integration and exact combined CI. No active migration, settings or reminders dispatched.
