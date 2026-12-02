# P12-11 / T6 — Read one employee's work-time state for a booking

Continuation of T5 (8c9c0886). Reuses the existing T1 event projector and T2 event table; no new registry, schema, write action or route mount.

- Scope: exact station, employee, booking IDs (strict lower-case UUIDs). The service takes a server-authenticated actor and SHA-256 session binding.
- PostgreSQL transaction uses the same station/employee advisory lock as the writer. Canonical booking/station, current employee or current station owner, active users, session and mandatory read-authority provider are checked before querying history and again before returning.
- Provider is mandatory and must independently lock/revalidate current accepted membership and assignment, owner epoch, session, historical disclosure policy and permission to disclose the employee-stream revision. No implicit grant from an ID or synthetic write command. Provider implementation and common lock-order review remain prerequisites.
- Reads the complete bounded canonical employee stream, not a filtered booking stream: the domain revision and overlap validation depend on all bookings. Validates stored command/event scope and linkage, revision and request IDs. Refuses incomplete or excessive history (10,000 rows, 4 MB JSONB text). The query assumes all writers use the shared lock; DB privileges and integrity constraints must be reviewed.
- Returns only exact scoped booking state, stream revision, explicitly closed milliseconds, active start (if any), lifecycle start/finish and correction count. No other booking IDs, totals, worker contact, raw events, correction reasons or customer data. Revision can reveal the number of stream actions: its disclosure must be explicitly permitted. Not-started is distinct from unauthorized or unavailable.
- Does not infer completed work from an active interval, authorize payroll, invoice or modify any tariff. Final checks do not guarantee atomicity with later HTTP delivery.
- Next: canonical T3/T4 read provider with historical policy and expiry/ownership tests, bounded HTTP read under T5 budget, cabinet state and stale-revision UX. Review current owner role rules, ingress limits, data minimization, real PostgreSQL grants, concurrency, web/Android and exact-SHA CI before enabling.

Seven synthetic scenarios authored, not executed or typechecked. No app, active migration, main, VPS, PR or manual CI changes.
