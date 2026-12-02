# P12-04 N — optional server composition

Single registrar for existing F/H endpoints only. Uses actual J provider and
K(L(M(independentPolicy))) authority; no parallel routes or grants. Default
off, explicitly supplied PG host and canonical authorizer only. Dependencies
must be the same primary PostgreSQL installation; a driver flag alone is
not proof of that relationship. Never mount using a mock authorizer.

Admission is mandatory per operation and per execution/disclosure phase,
outside the retryable transaction; receives only the bearer hash and exact
scope. Host must supply a durable distributed principal-wide budget,
operation policy and real legal vehicle binding, not a constant allow.
Query and returned-row counters cover all inner callback calls and retries
of that callback, not initial outer lock acquisition or unrelated auth SQL.
A budget failure cannot be caught to permit a successful transaction.
Limits are explicit host parameters and hard capped; returned-row checks
do not prevent the SQL engine from doing work before a result returns.

A committed append followed by disclosure failure is uncertain to the caller;
retain original request ID and use authorized receipt lookup, never automatic
replay with a fresh ID. No stock reservation or purchase is created.

Still blocked: canonical P9-04 ACL integration and inactive evidence DDL,
operation permission, real evidence and demand providers, actual durable
admission, lock order, statement/lock timeouts, query plans, anti-ABA and
retention policy, route mounting, browser/Android and combined PG/CI.
Six mock scenarios authored, not run/typechecked.
