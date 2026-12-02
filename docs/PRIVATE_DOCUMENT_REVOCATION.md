# P12-19 — Private document revocation (S4)

Related #355/#345/#107/#335; journal #278. Extends S1–S3 in the same isolated
candidate. Existing verification policy and routes unchanged.

## Authored cases

`server/test/privateDocumentRevocation.test.ts` adds six synthetic HTTP/PG
regressions:

1. Pending photo replacement removes old ID and rejects stale review.
   Positive binary read checks exact bytes, no-store and nosniff; guest and
   unrelated accounts cannot retrieve the replacement.
2. Previously approved photo remains in historical verification records
   until explicit erasure, but cannot approve a pending replacement.
3. Injected foreign userId on account-scoped deletion cannot delete another
   performer's files; only caller's documents are removed.
4. Synthetic stale moderator context is denied by the service's live role
   check, with no view audit or review mutation.
5. Explicit erasure removes all owner revisions, invalidates verification,
   removes old file and review access even for staff, preserves other
   account, and records the existing erasure audit.
6. Voluntary reupload yields a new ID and never resurrects deleted IDs.

The cases use actual routes except the explicitly identified stale-role
service test. They exercise the existing disposable DB setup, not real
documents. They are stateful and sequential within this test file.

## Boundaries and next acceptance

The existing code preserves approved copies until explicit erasure.
These tests do not alter retention policy, disable the work line, or
assert erasure of already downloaded files, logs, backups or external
copies. A read authorized before erasure may already be in flight.
A concurrent upload and erasure serialize on the profile lock, but that
alone does not identify a delayed pre-erasure upload intent that obtains
the lock after erasure; preventing stale resurrection requires a defined
generation/consent boundary and coordinated transaction-level tests.
No reproduced incident or change to production behavior is claimed.

Future tests: controlled overlapping upload/delete/review operations,
staff session revocation during downloads, browser object URL cleanup,
native WebView back-stack and offline state. Keep policy approval and
live organization authority separate from test fixture assumptions.

Run only after coordinated CI approval, with the disposable PostgreSQL
database; the shared setup drops the public schema. From server/:
```sh
node --import tsx --test --test-concurrency=1 test/privateDocumentRevocation.test.ts
```
No test execution or typecheck in this stage. No changes to app, schema,
shared CI workflow, main, VPS, or existing UI. S1–S4: 25 authored cases,
not 25 verified cases.
