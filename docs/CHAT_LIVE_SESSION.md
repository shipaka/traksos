# Live chat session binding (P12-19 / #115)

Candidate S15 extends S14 8b6d0aaeff525e5eefac6d6722b779e85ee28783.

Both existing HTTP chat routes now pass the canonical SHA-256 bearer digest to ChatService. No change to public request schema or response envelope, no bearer in message metadata, no new storage. Internal list/post signatures require the digest, so any other direct callers must be adapted explicitly; missing digest fails closed.

After the existing order/account/driver authority checks, the same transaction verifies the exact actor/session row with FOR SHARE OF s. Session expiry and temporary admin preview expiry are checked against PostgreSQL clock_timestamp, together with active and nondeleted account conditions. Repeat this check after reading history and after inserting a message, before returning from the transaction. An expired session at that check rolls back a send, rather than producing a misleading failure after successful commit. Notification behavior after commit is unchanged.

## Verification and limits

Seven authored tests (two helper and five mocked service scenarios), plus S14 fixture adaptation; not executed or typechecked. Cumulative S6-S15: 64 authored scenarios. The synthetic transaction does not establish real rollback or lock behavior. PostgreSQL integration must test concurrent session deletion/logout/password reset, expiry during lock waits, deadlock/retry behavior, preview expiry, and miniPg development support. Existing route authentication checks staff allowlists; S15 does not independently reload those policies. Lock order remains order -> account -> driver assignment if applicable -> session; cross-module lock ordering requires review. This is not instantaneous revocation or a guarantee against disclosure between transaction commit and HTTP response serialization. No automatic POST replay, no new client/UI/DDL, no changes to legacy WS/push/GPS. Code search was unavailable; audit any other internal ChatService callers during integration.

Apply only the two narrow route changes to the current combined app.ts, preserve all other staged route changes. Main advanced to c38baacc7893b6195cf55f0d23d703ba3a3565b2, but the compare file list was capped; full rebase reconciliation remains required. No main/VPS/shared PR/manual CI changes.
