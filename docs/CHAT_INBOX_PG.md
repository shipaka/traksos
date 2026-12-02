# P12-19 — Chat inbox PostgreSQL regression (S19)

Extends released S18; no production code or routes changed.

Authored four real PostgreSQL scenarios in `server/test/chatInboxPg.test.ts`:
- 105 newer inaccessible rows must not displace two visible notifications or inflate unread totals. Historical chat title/body/JSON minimized; ordinary notification preserved.
- Individual read refuses foreign account, foreign order and malformed/missing order IDs. Authorized marking is repeatable.
- Bulk read touches only visible rows; hidden and other-account rows remain unread.
- Removing the assigned performer hides prior chat notifications and prevents individual/bulk marking; the order owner retains access.

These are sequential synthetic fixtures, not a simultaneous revocation test. They call the actual S18 service on the canonical DB rather than route mocks. They do not prove HTTP session revocation, driver ACL, final-response fencing, push/Android behavior, or privacy-export policy.

## Future execution — not run

Use the repository's existing test runner on this test file alone, with explicit `TRAKSOS_CHAT_INBOX_PG_TEST=1` and `TEST_DATABASE_URL` pointing to an isolated local/CI `traksos_test` database. The shared setup resets public schema; never point it at production or share it with another schema-reset suite. S16 opt-in must be disabled. No miniPg fallback accepted. The default run skips this suite. Reconcile against current main and inspect actual migration/schema compatibility before execution.

No real PG test, typecheck, CI, deployment, or release acceptance has been performed. Existing S18 and cumulative S6–S18 acceptance gates remain in force.
