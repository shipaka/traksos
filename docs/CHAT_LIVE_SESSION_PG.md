# Real PostgreSQL chat session regressions (P12-19 / #115)

Candidate S16 extends released S15 4f61e8d99a5adb1ce4e4745a24d6edef82dba642. Five PostgreSQL integration scenarios have been authored, not executed or typechecked.

## Run only in an isolated disposable environment

The existing integration setup deliberately drops and recreates the public schema and applies migrations. NEVER point it at a live server or any database containing useful data. The new suite skips unless TRAKSOS_CHAT_PG_TEST=1 is explicitly provided. It also requires an explicit TEST_DATABASE_URL for the database named traksos_test, local/CI host only, no connection overrides, and non-production NODE_ENV. These guards are additional precautions, not a substitute for provisioning a disposable database. Do not run this suite concurrently with other tests that use the same schema.

With dependencies installed and a disposable PostgreSQL instance running, from server/:

```sh
TRAKSOS_CHAT_PG_TEST=1 TEST_DATABASE_URL=postgres://postgres@127.0.0.1:5432/traksos_test node --import tsx --test --test-concurrency=1 test/chatLiveSessionPg.test.ts
```

The example requires local test authentication to be configured. No production credentials. The suite asserts the actual db.driver is pg; miniPg is not a substitute.

## Coverage

- Actual HTTP owner chat POST/GET, then logout denial on HTTP and the old authenticated service snapshot.
- Exact actor/session mismatch despite a valid different-account session.
- The production session-lock helper, concurrent delete on a second real pool transaction with lock_timeout, then successful logout after release.
- Wall-clock expiry after a real message INSERT: controlled query delay, second session check, database row count unchanged after rollback.
- Wall-clock expiry after a real history SELECT: service denies before publication.

The expiry tests deliberately set synthetic session lifetimes to four seconds and delay only after the actual operation, up to six seconds. They assert the operation was reached rather than accepting an early failure as proof. Test-only order status/assignment setup does not simulate full dispatch or payment. The share-lock scenario tests the helper, not all concurrent full-service lock orders. Real password-reset concurrency, deployment/legacy WebSocket and push behavior, post-commit response race, miniPg and combined CI still need separate coverage. The usual test command will skip this opt-in suite until the integration runner explicitly enables it. No workflow changes or CI launch, production SQL execution, main or VPS changes.

Cumulative S6-S16: 69 authored scenarios (64 previously authored + 5 new PostgreSQL scenarios). Do not report as passing before a real run.
