# P12-20 — receipt execution lifecycle (V)

The internal runner composes the actual T batch reader and U PostgreSQL
admission adapter. Create one runner per process for all trusted operator
requests. Reader and budget connections must be separately provisioned.
A distinct object reference is checked, but does not prove distinct database
roles or pools. No HTTP mount or default production policy is supplied.

A trusted server context supplies the scope, stable pseudonymous actor key
and irreversible session-specific authorization epoch. These fields and
prepared intents are copied before asynchronous work. Each independent
authorization call must verify the exact pinned identity and epoch; an
expired or revoked epoch must never become valid again. The runner does
not implement or certify the underlying authority provider.

One operation per actor across scopes, and an explicit per-runner global
in-flight limit, prevent local parallel execution. Proposed structural
bounds are 1–25 items, 1–16 concurrent actors and 10–120000 milliseconds
for the whole request. Production values require approval. The existing
durable rate budget remains mandatory across processes.

A monotonic deadline fences authorization and admission before and after
awaits, aborts the external authority signal and discards late results.
The caller receives unavailable on timeout. A slot remains occupied until
the underlying operation actually settles; a permanently hung provider or
driver may block capacity and requires operator intervention. No cancellation
of an already running database query, rollback of a committed budget charge,
replay of a financial command, or distributed semaphore is claimed.
A blocked event loop can delay timer delivery, so this is not a hard
real-time guarantee.

Seven synthetic scenarios cover composition, local limits, timeout retention,
identity mutation, malformed context and budget denial. They are authored,
not executed. Real provider epoch invalidation, hard pool/query cancellation,
role isolation, distributed concurrency, PG failover, retention and restore,
load tests and independent acceptance remain open. No active migrations,
grants, production activation, main, VPS or manual CI changes.
Integrate the cumulative sibling delta after R with the independent ingress
and catalog work, without merging the sibling wholesale.
