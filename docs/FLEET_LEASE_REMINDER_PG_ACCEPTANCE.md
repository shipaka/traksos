# P12-07 — isolated PostgreSQL acceptance package (AN–AP)

AN provides a separate opt-in real PostgreSQL harness for the exact six candidate SQL files. No shared setup/drop-public helper, production URL or migration runner is used. It requires TRAKSOS_LEASE_PG_TEST=1 and an explicit TRAKSOS_LEASE_PG_URL with a loopback host, port and database name traksos_lease_test; URL query options are rejected. The server identity and primary status are checked before creation of a random schema; only that generated schema is dropped. Use a disposable local PostgreSQL instance with a dedicated test login and no forwarding to a live service. The harness uses synthetic data and a minimal isolated inbox table, not the canonical production notifications table.

AO tests real grant constraints/irreversible revocation, preference bounds, queue claim state and uniqueness, and invokes actual AF retention and AG backlog on SQL-created fixtures. AP invokes actual receipt and inbox services with synthetic evidence to check four concurrent duplicate attempts, final authority rollback, real inbox constraint failure, retry and stale/missing evidence. The synthetic authority intentionally does not prove AB's real canonical locks or membership authorization.

## Deferred execution

From the server directory, after provisioning the disposable DB and installing dependencies, run only:

    TRAKSOS_LEASE_PG_TEST=1 TRAKSOS_LEASE_PG_URL='postgresql://test_user:YOUR_LOCAL_TEST_PASSWORD@127.0.0.1:5432/traksos_lease_test' node --import tsx --test --test-concurrency=1 test/fleetLeaseReminderStoragePostgres.test.ts test/fleetLeaseReminderReceiptPostgres.test.ts

Do not reuse production credentials or enable this opt-in in the VPS. Without explicit opt-in these eight tests skip; skipped tests are not evidence of acceptance. Never set the flag without the local database. No tests were run or typechecked in this stage. No runtime source, migrations, package scripts, main/VPS, PR or CI changed.

## Remaining integration acceptance

Reconcile candidate DDL with actual canonical organization, vehicle, legal and notification schema; test with real runtime and writer roles including AI/AJ/AK and AM approval, actual grant-bound authority, lifecycle revocation, lock ordering, worker claim expiry and concurrent recovery, failover/clock rollover, restore and role protections. The isolated suite does not establish these properties. Freeze the exact candidate before integration; preserve all previous stage history; no production enablement until real PostgreSQL and combined CI are green and policy/authority owners approve.
