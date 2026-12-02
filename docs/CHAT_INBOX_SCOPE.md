# Chat inbox visibility (P12-19 / #115)

Candidate S18 extends S17 499b1630b6377480e58f0733a756a92ea4109924.

The existing /api/me/notifications GET and two read routes use the same chat recipient predicate as S17 fanout. For chat/chat_push notifications, a stored orderId must have canonical UUID syntax, refer to an existing order and resolve the current recipient as eligible owner, assigned performer or original driver with live assignment. Invalid or missing IDs and revoked recipients are hidden. The SQL filters before the latest-100 limit and calculates unread count in the same statement. Visible historic chat notifications are projected to the generic S17 title/body and only canonical orderId data; no legacy text or arbitrary payload is returned. Non-chat notification fields and visibility are unchanged.

Individual mark-read and same-user idempotent retry enforce the same predicate. Foreign, missing and no-longer-visible chat notifications produce the same 404. Bulk read affects only visible unread rows. No stored records are deleted or rewritten, except the existing read_at updates.

## Verification and limits

Six additional mocked/pure scenarios authored, not run or typechecked (81 cumulative S6-S18). Confirm actual PostgreSQL query syntax, JSONB malformed IDs, window count/limit, update alias and correlated subquery behavior, miniPg compatibility, and performance on large inboxes. Need actual driver reassignment/role-change HTTP integration and old APK unread/deep-link coverage. A current query snapshot is not a final response authorization fence; access may change after the statement. No new session transaction lock on these routes, no global notification ACL, no removal of already delivered or cached notifications. The distinct privacy/data-export route was deliberately not modified; historical stored text may still appear there and needs separate legal/authorization review. No production data migration, push recall or claim of universal content erasure.

Main observed f1d42bc159bba0e603b1ba0fbd42cfe1d2dfb50d; reconcile exact notification routes/import with current main and combined S15 app.ts changes. No main/VPS/shared PR/manual CI changes.
