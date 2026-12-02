# P12-20 — admission budget for historical receipt reconciliation (U)

The batch reader now requires a successful admission reservation after initial
historical authorization and repeats the authorization fence before receipt
reads. No budget provider or denied/ambiguous reservation means unavailable.
A reservation does not authorize disclosure; no automatic refund or retry of
financial mutation commands is performed.

The candidate PostgreSQL function serializes global and per-operator counters
under one policy row lock, charges the number of items rather than requests,
and obtains the window from the database clock after locking. A backwards
bucket is denied; on forward rollover old actor counters are removed under
the same lock. No rows or default policy are installed. Proposed structural
bounds are 60–3600 seconds, 1–5000 global items per window and an actor
limit no greater than the global limit. These bounds are not approved
production values. Window settings must not be changed with live counters;
disable and review controlled reset first.

The adapter uses a separate primary PostgreSQL budget connection with
statement/lock timeouts and a fixed scope plus stable server-derived
pseudonymous actor digest. Trusted authorization must derive that digest
from the actual operator identity, consistently across scopes and sessions.
The ordinary application, publisher, reviewer, selector, revoker and
historical reader must not have direct budget-table DML or unrestricted
budget EXECUTE. Provision a separate narrowly scoped budget executor and
extend the parallel role/function/catalog inventory before activation.
The SQL candidate is not an active migration and no GRANT is supplied.

The fixed window permits boundary bursts and does not limit concurrent
in-flight reads. Durable admission is not a semaphore or epoch revocation
fence. The global lock makes counters atomic but requires production capacity,
contention, rollback, clock/failover and multi-session tests. A lost commit
acknowledgement is conservative denial, possibly consuming budget; do not
automatically refund. The candidate must be reviewed for actual role identity,
retention and restore policy, hard timeouts for external authorization,
cross-process concurrency and final live authority. Trusted budget role,
actual policy, operator mounting and production verification remain open.

Five mock budget cases and two additional batch cases were authored, not
executed. Earlier receipt/batch tests are not claimed green. Integrate the
cumulative sibling delta only after R, together with the separate ingress
and catalog branches. No main, VPS, active migration or manual CI changes.
