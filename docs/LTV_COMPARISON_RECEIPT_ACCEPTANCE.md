# P12-20 — receipt acceptance handoff (Z)

Status: candidate code and fixtures authored, none executed. The sibling
branch is not a standalone deployable feature. Transfer its delta after R,
reconcile with the separate ingress/catalog/storage branch, and review the
actual current main before any active migration or cabinet mount.

## Disposable database preparation

Use a fresh isolated database and fresh connections, never the application
database. Install J/Q/R and the reviewed candidate SQL for historical
receipts (S), rate admission (U), cluster guard (W), primary identity (Y).
Do not install production grants or policy rows for the rollback fixtures.
Run as an isolated test owner with reviewed access to pg_control_system().
For every file use psql -X -v ON_ERROR_STOP=1 -f <file>; retain exit status
and sanitized logs. Any error is a failed or refused run, not acceptance.

| Fixture under docs/sql | Assertion groups |
| --- | ---: |
| ltv_comparison_receipt_regression_candidate.sql | 7 |
| ltv_comparison_receipt_budget_regression_candidate.sql | 7 |
| ltv_comparison_receipt_cluster_regression_candidate.sql | 7 |
| ltv_comparison_receipt_primary_regression_candidate.sql | 5 |

The new fixtures roll back all writes. The budget fixture rejects nonempty
policy/actor tables and near-boundary setup; a boundary crossed during
execution may require a repeat on a fresh isolated database. The cluster
fixture uses a fresh backend and checks rollback releases, not interprocess
contention. The identity fixture uses local identity only for equality
testing; it is not independent infrastructure attestation.

## Independent session acceptance

Run the following separately on another disposable database. Use synthetic
actors A and B, distinct actual login sessions and a single healthy primary.
Configure only reviewed test roles, policy and synthetic data; destroy the
database afterwards. No runtime grant is provided by this document.

1. With cluster policy enabled and one slot, session A begins read committed
   and acquires actor A. Session B begins independently; actor A acquisition
   must return null. Roll back B, begin again; actor B acquisition must
   return null while A holds the only slot. Roll back B again. A confirms
   its slot, then commits. B starts fresh and must acquire actor B.
2. With two slots and no existing transactions, A acquires actor A; B must
   still reject actor A but can acquire actor B in a fresh transaction.
   A third independent session cannot acquire any remaining global slot.
   Release both transactions; a fresh session can acquire again.
3. While A holds a slot, maintenance attempting a policy update with a
   bounded lock timeout must not change policy. After A ends, maintenance
   can proceed. Do not modify a live rate-window definition in place.
4. Configure a test global budget of five and per-actor budget of three
   away from a window boundary. Concurrent reservations from distinct
   actors must serialize; total committed charges cannot exceed five.
   Two reservations by actor A cannot exceed three. Inspect committed
   counters as test owner. Rollback and disconnect-before-commit must not
   retain the uncommitted charge. A lost commit acknowledgement must not
   trigger replay or refund.
5. Terminate the dedicated guard backend while the independent read/provider
   is paused. Resume it: the next ownership fence must deny disclosure.
   The local runner retains its in-flight slot until actual work settles.
   Do not assert hard cancellation of an independent query.
6. Verify real login ACLs: reader can call only receipt and identity
   functions in the protected schema; budget only reservation and identity;
   guard only acquire/holds and identity. Ordinary app cannot call these
   five. Direct relation/sequence DML and schema CREATE must be denied.
   Test role inheritance, PUBLIC grants and owner/control-data permissions.
7. Pin approved primary identity independently. A different cluster,
   database OID, postmaster restart or recovery server must not match.
   Check all three pools. Restart/failover requires reviewed repinning and
   fresh acceptance; this does not establish a split-brain fence.
8. Exercise the actual role-pinned runner with real authorization revocation
   during receipt reads, epoch changes, timeout, rollback and lost
   acknowledgement. No late result or prior transaction retry may be
   exposed as a new confirmation. Verify that missing receipt remains
   inconclusive and that historical confirmation never asserts current
   publication.

## Integration release boundary

Run the existing TypeScript scenarios (51 authored in sibling through Y)
and all SQL fixtures only during coordinated testing. Verify exact bodies,
roles, ACLs, constraints and protected schema inventory with the separate
catalog branch. Confirm dedicated pools, timeout/capacity policy, identity
source, authorization provider and restore behavior. Add explicit approval
before enabling any policy. No actual mount, grant, active migration,
production configuration, main merge or CI launch is included here.
