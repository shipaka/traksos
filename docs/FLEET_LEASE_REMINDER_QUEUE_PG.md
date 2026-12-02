# P12-07 — queue PostgreSQL acceptance (AQ–AS)

Extends AP with eight opt-in scenarios using the actual AC queue, actual receipt reservation and inbox persistence, the isolated six-file candidate DDL, and synthetic authority only. AQ covers parallel admission/claims and SKIP LOCKED contention. AR covers committed receipt after injected pre-settlement failure, expired claim recovery, and final authorization rollback. AS covers exhausted claims, last attempt, prior Moscow day, epoch mismatch, revoked/disabled admission. The harness normalizes inet_server_addr using host() before checking loopback; no other harness behavior changed.

Run in the disposable local traksos_lease_test database using AP's explicit opt-in and URL, from server:

    TRAKSOS_LEASE_PG_TEST=1 TRAKSOS_LEASE_PG_URL='postgresql://test_user:YOUR_LOCAL_TEST_PASSWORD@127.0.0.1:5432/traksos_lease_test' node --import tsx --test --test-concurrency=1 test/fleetLeaseReminderStoragePostgres.test.ts test/fleetLeaseReminderReceiptPostgres.test.ts test/fleetLeaseReminderQueuePostgres.test.ts

These tests use database Moscow day at fixture creation, so do not run across its midnight boundary; an actual rollover suite with controlled DB clock remains required. Synthetic authority is not proof of AB canonical lock ordering or real legal evidence. Injected settlement failure is not a real lost COMMIT response, process kill, failover or restore simulation. No production table, roles, secrets, timers or messages are involved. Eight additional scenarios authored, not run/typechecked; default skip. Actual PG, role/authority/worker lifecycle acceptance and combined CI are still mandatory. No active migration, main, VPS, PR or shared path changes.
