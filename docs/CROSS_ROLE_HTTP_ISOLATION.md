# P12-19 — Cross-role HTTP isolation, stage S1

Related: #355, #345, #107, #335; coordination #278.

## Implemented candidate

`server/test/crossRoleHttpIsolation.test.ts` adds six synthetic HTTP/PostgreSQL
regression scenarios using the existing disposable test harness, with real
authenticated routes and positive owner controls:

- Foreign order ID, chat, payment and photo metadata reads; client and performer archives.
- Anonymous access to private order routes.
- Foreign cancellation and chat write; order status/cancellation reason unchanged.
- Driver replacement through the existing QR workflow: prior creator and newly
  assigned driver must not inherit historical order access; owner retains access.
- Raw document file content and content type: owner reads exact synthetic bytes;
  other accounts and guest denied, no unauthorized staff audit entries.
- Explicit session logout: old token rejected, fresh session can read own order.

The unassigned performer is deliberately offline: a legitimate active dispatch
offer is not equivalent to unrelated access. Denied object reads must be 403/404,
not a successful empty response or a server failure. Guest/revoked session must
be 401. The tests express desired access behavior, not proof the current server
already satisfies it.

## Execution and safety

Do not execute against VPS, production or shared customer databases. The
existing setup helper drops and recreates the public schema. Use the existing
CI-created disposable PostgreSQL database or a dedicated local test DB.
The suite is discovered by the existing server test glob. For a scoped run
from `server/`, only when coordinated and a disposable DB is available:

```sh
node --import tsx --test --test-concurrency=1 test/crossRoleHttpIsolation.test.ts
```

Auth uses only the existing test SMS/push/payment providers. Synthetic data only.
No new app routes, real user lookup, business logic, UI, schema, CI schedule,
or production configuration.

## Remaining acceptance

- Execute TypeScript and disposable PostgreSQL tests on exact candidate HEAD;
  investigate failures as security regressions, without weakening assertions
  or claiming that all access paths are covered.
- Add assigned performer vs former performer, positive staff audit and live
  role-revocation scenarios; payment records with nonempty synthetic evidence,
  raw order-photo ID mixing, exports and document deletion.
- Cover two actual organizations using the accepted membership model, and
  driver transfer between organizations after canonical implementation lands.
- Web and Android: auth/session generation, cache eviction on account or
  organization switch, offline views, back stack, direct deep links, downloads.
- Link failures to existing security/operations issue and #278, no parallel
  production log or automatic exposure of sensitive payloads.
- Schedule recurring negative tests only after coordination of shared CI.
  No manual CI started for this stage; no test, merge, or deployment asserted.
