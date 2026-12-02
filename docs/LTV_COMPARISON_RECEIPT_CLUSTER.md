# P12-20 — receipt cluster guard (W)

The receipt execution runner now requires a third separately provisioned
PostgreSQL connection for coordination. All workers must use one healthy
primary database. A candidate SQL policy row, disabled by default and not
installed by the script, governs 1–16 cluster slots. Per-process admission
and the existing global/per-actor rate budget remain mandatory.

The guard takes a transaction-level actor advisory lock, then a numbered
global advisory slot. Actor identity is the trusted stable digest, not a
caller-provided value. Hash collisions deny or serialize conservatively.
The two lock namespaces must be reserved in the deployment inventory.
The policy row is locked for share throughout work: maintenance must drain
operations before changing it. The guard does not issue session-level locks.

The same backend's lock ownership is checked before work, around each
authority/admission step and at completion. Lost ownership is sticky.
A retry of the existing Db.tx callback cannot replay work or publish a prior
result. A failed or uncertain commit, elapsed deadline or lost lock returns
unavailable. The local slot is held until actual work settles; the database
transaction ends and releases its locks without a separate lease release.

Candidate statement/lock limits are 5s/2s and idle-in-transaction limit
180s, while the existing runner deadline is at most 120s. These are not
approved production settings. Long idle transactions can be terminated,
and a disconnect or primary failover can release advisory locks while a
separate driver/provider still executes. A later fence discards its result,
but cannot undo an already committed budget charge or cancel that work.
No split-brain, hard cancellation, cross-database or post-commit atomic
authorization guarantee is claimed.

Before activation: configure distinct role/pool identities, verify exact
SQL/function/table ACL and manifest alongside S–V, prevent session lock
reuse, confirm namespace isolation, primary routing, role and lock behavior,
capacity, pool acquisition timeouts, two-process contention, rollback,
commit uncertainty, idle disconnect and failover. Advisory locks alone are
not a security boundary against arbitrary SQL-capable principals. The
ordinary app must not be able to invoke these protected functions directly.
No role grants or policy rows are created, and no active migration or HTTP
mount exists. Seven standalone mock scenarios and two additional execution
scenarios were authored, not run; previous scenarios were adapted.
Integrate the cumulative sibling delta with the separate catalog/storage
work after R, without merging the sibling wholesale.
