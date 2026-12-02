# Historical comparison receipt (P12-20 / #324 / #339)

Candidate S, separate sibling of R to avoid the parallel revocation writer.
Integrate only these four new files after Q/R and reconcile with revocation.

When selector or stop acknowledgement is lost, the operator must not infer
failure or retry a mutation based on a timeout. The immutable event stream
already records a globally unique reference and scope/generation/bundle.
The fixed read function checks all four fields, including null bundle for stop.
It returns only the exact successor generation, not data or current status.
A recorded receipt may be historical, expired, superseded or revoked.
No row, timeout, malformed data or denied authority is not_confirmed, never
a statement that a write did not happen.

The internal adapter snapshots the exact intent, enforces PG primary, read-only
transaction and statement timeout, rechecks independent historical access and
validates lossless bigint generation. No HTTP, dashboard activation, additional
registry, write retry or financial mutation. The generic Db.tx may retry
serialization failures internally; this operation is read-only and does not
execute a command again.

Before release: independently scoped historical ACL, dedicated least-privilege
reader and fixed schema ownership, real PG candidate Q/R installation and
negative/parallel transaction tests (including lost commit acknowledgement,
stop, revocation, ref mismatch, replica/failover and post-read authority race).
Retention and restore must preserve event/reference identity. No grant,
production migration, actual provider or atomic authorization claimed.
The seven synthetic TypeScript tests are authored, not executed.
