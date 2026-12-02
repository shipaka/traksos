# Live chat actor scope (P12-19 / #115)

Candidate S14 extends released S13 811e03b7d39a76360f9cd369865ad8fe625a9fa4.

## Existing read and write authority

ChatService.list and ChatService.post already lock the order and current account, but the prior owner and performer branches accepted a matching historical ID without requiring a relevant live role. Both now reuse one actor-scope decision under the existing account row lock. It requires the authenticated and locked account to match ID, phone, owner, normalized roles and active status. Deleted accounts and expired temporary previews are excluded by the locked SQL query. Changed roles fail closed instead of gaining new privileges inside an old request.

The owner must remain an independent client; the assigned performer must still hold a performer role (master, tow, service); the original driver must remain under the same owner and pass the existing current vehicle assignment query. Unchanged administrator/moderator access remains subject to existing authentication. Valid archived history remains readable under the same live actor rules; closed chats remain read-only.

## Tests and limits

Seven authored tests: five pure actor decisions and two mocked ChatService read/write cases proving denial before message access or insertion. Not executed or typechecked (57 cumulative S6–S14). The mocks are not real PostgreSQL locking proof. Confirm PostgreSQL and development miniPg compatibility with the locked query and clock_timestamp; confirm the independent-client and performer-category policy against real legacy accounts. No new session-row lock or staff phone allowlist revalidation is added within this transaction, no service-specific performer-kind change, no atomic post-commit disclosure fence, no changed push or legacy WebSocket payload, and no new permission grant. Actual session revocation and row-lock ordering, recipient policy, combined S5/S13 integration, browser/Android and CI remain mandatory.

No main, VPS, shared app or PR edits, active migrations or manual CI.
