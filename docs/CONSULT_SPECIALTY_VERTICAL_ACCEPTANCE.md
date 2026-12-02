# P12-09 integrated package — acceptance and release gates

The sibling is based directly on the pinned current main. Preserve source branch and do not squash old app/client files onto a later main without reconciling changed hunks. Review this as one package, not dozens of historical branches.

| Area | Implemented in branch | Required before activation |
| --- | --- | --- |
| Source consolidation | exact 116 added blobs carried over; current app.ts reconciled | verify future main divergence and concurrent shared-file changes |
| Admin tariff authority | current createApp reserved namespace, review/decision opt-in, immutable approval and password grant | actual approved tariff/approver policy, real schema/privileges, parent UI capability |
| Client preview | mounted default-off capability and quote roots, actual consultation screen preview | approved registry/clock policy, browser/Android and ingress test |
| Legal and tariff | canonical offer and consent locks, independent audit-bound revision | real PostgreSQL lock/time-boundary and role tests |
| Storage | quote, pending, terms, admission and confirmation candidate SQL | disposable PG application, review FK/retention/grants/immutability, restore and rollback |
| Request limits | fixed paths, raw headers, strict JSON, byte/deadline/concurrency caps | test slowloris, checkContinue, disconnect, duplicate keys and reverse proxy isolation |
| Payment | none enabled; existing checkout untouched | actual canonical bank/payer/payment authority, never use mock to accept real money |
| Order creation | pending/consume/receipt components carried over | shared fleet spend lock, canonical writer, commission freeze, audit/outbox, historical recovery and legacy bypass cutover |
| Dispatch | specialty dispatch classifier and candidates carried over | integrate canonical auction and acceptance, ensure owner approval and no wrong specialist |
| User interface | quote preview in existing Consult; full review/consent/admin workspaces carried over | integrate full review and admin capabilities, verify agreed mobile/desktop design and accessibility |

Acceptance fixture: real loopback Node HTTP with mock DB and synthetic isolated-proxy headers, exercises actual root and composition through capability and quote paths; all purchase paths remain unmounted, malformed requests denied before DB/auth, lack of authority denies quote. This is not a real database/proxy/browser test. No test or typecheck executed. CI and deployment must be a single coordinated handoff, not repeated parallel per-stage jobs.
