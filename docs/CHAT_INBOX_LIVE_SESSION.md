# S20 — live session fence for notification inbox

Three existing authenticated inbox routes now pass the canonical bearer digest to the S20 service. Request and response shapes are unchanged. The service uses the existing S15 session validator before and after the S18 operation in one database transaction. Invalid digest, absent session or session expiry is rejected. Mutation failures propagate to the transaction boundary for rollback.

S18 current audience filtering remains in effect. The shared session-row lock fences concurrent session deletion until transaction completion; wall-clock expiry is checked twice. This does not lock every order, vehicle and account authority row, close the post-commit network-send race, or guarantee instantaneous revocation. No new notification permissions, history deletion, or privacy export changes.

Seven synthetic scenarios were authored, not executed or typechecked. Mock transaction tests demonstrate failure propagation only, not actual PostgreSQL rollback or concurrency behavior. Real PG tests must cover expiry during reads and mutations, concurrent logout and account/role/vehicle reassignment, lock ordering/deadlocks, schema compatibility and final disclosure. S19 PG scenarios remain opt-in for a disposable database. Review miniPg compatibility and reconcile exact route/import hunks with main and the aggregate security branch before CI.

No active migration, main, deployment, or manual CI changes.
