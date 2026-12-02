# P12-02 T8 — PostgreSQL contact admission and budget

Candidate implementation of T7 admit and reserve. Independent current canonical
owner/assigned driver and session query, with common order transaction advisory
lock and row locks. Release verification is mandatory and rechecked. The arrival
service/status restriction applies to read/change, but not withdrawal. Withdrawal
still requires the current canonical participant; historical withdrawal after a
transfer is not enabled. Neither method grants the actual T2 write or T6 read.

Each admitted attempt reserves four fixed one-minute counters: global, actor,
actor/session and actor/order. Each lane (read/change/withdraw) has independent
counters and an explicitly configured positive cap at each scope. No production
defaults are selected. All increments commit together, or a refusal/DB error,
clock bucket change or loss of participant rolls them back. A successful
reservation is not refunded if the subsequent command fails. Over-limit requests
do not grow the counters. Fixed windows allow boundary bursts; not a rolling limit.
Global lock contention and malicious exhaustion remain load-test subjects; separate
withdrawal capacity is not a guarantee of availability.

A stable dedicated 32-byte secret derives scoped keys with HMAC-SHA256. No raw
session hash, user ID, order ID, or phone is stored in this budget table. Keys are
pseudonymous, not anonymous. Global keys are constant. All workers must share
identical caps and secret; changing the secret during a window resets scoped
counters and must be prevented by deployment policy. No key is returned to clients.

## Release requirements

- Inactive SQL only: verify PostgreSQL schema, roles, table ownership, RLS,
  runtime privileges and cleanup role. Runtime must not reset or delete counters.
- Select actual caps after measured load/abuse review; bound connection/lock waits,
  size retention and cleanup with DB time and restore/clock rollback protection.
  Global first ordering serializes reservations in the same lane; evaluate throughput.
- Real PG parallel reservations/rollback/restart/multi-worker tests and withdrawal
  availability; exact admission scope across all canonical authority writers.
- T5 deployment and restore fencing, T7 receipt disclosure and ingress, actual
  composition and web/Android integration still required.
- Eight synthetic tests authored, not run or typechecked. No mount, migration,
  notification, financial or production changes.
