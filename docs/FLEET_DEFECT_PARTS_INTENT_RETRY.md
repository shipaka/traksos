# P12-04 Q — durable exact issuance retry

Request uniqueness is scoped to organization, owner, vehicle, sheet/revision
and actor. It intentionally excludes session and membership so a change of
session or assignment cannot silently replace an existing request. The
existing intent still binds the original session, membership and full command.

Issuance performs independent live approval and revalidation, attempts an
INSERT ON CONFLICT DO NOTHING, and then reads the exact active unused intent
within the canonical transaction. The original intent ID is returned only
when scope, action, command digest and current approval all match. Its expiry
is never extended. An expired, consumed or changed request returns conflict;
revoked permission denies disclosure. No new request is generated automatically.

The candidate unique constraint must be reviewed alongside O/P/C DDL. It is
not active. Retention must preserve request uniqueness for the approved retry
window; deleting unused intents without a durable tombstone could allow reuse.
Canonical locks, real READ COMMITTED visibility, approval version invalidation,
quota, final disclosure fence and real concurrent PostgreSQL rollback tests
remain required. An internal issuance API is not yet exposed to the UI.
Five synthetic regression scenarios authored, not run or typechecked.
