# Chat recipient scope and notification minimization (P12-19 / #115)

Candidate S17 extends S16 eaf24fe6d65c7b57120f92bf00101fe59407a559.

Chat-specific recipient query uses existing orders/users/vehicles, requiring active nondeleted account and valid preview lifetime, current owner role and independent account, assigned performer role, or original driver with live owner/vehicle assignment. It is reused for chat participant display and user/system-message fanout, without changing generic order recipients. No staff or candidate is added merely by holding a role.

New chat push and durable notification inbox entries carry generic title/body and existing orderId link, not sender name, order number or message excerpt. Existing notifications are not rewritten; the order link still requires authorization. The preexisting historical financial system-message redaction is shared by HTTP history and legacy performer socket fanout. New hint-mode clients continue to receive only chat_hint. Legacy sockets otherwise retain compatible chat message data. Recipient lookup or system-notification failure after message persistence does not invite repeating the committed operation.

## Verification and limits

Six additional authored tests, existing S15 fixtures adapted; 75 cumulative S6-S17, none executed or typechecked. SQL predicate inspection and mocked fanout are not proof of actual PostgreSQL behavior. Verify current owner/performer role policies, actual linked-driver revocation, inbox and push delivery, real PG including miniPg development compatibility, old APK and combined CI.

Recipient lookup is a current snapshot, not an atomic grant at socket write or external push delivery. Membership changes can race fanout. Legacy sockets still receive chat contents, and queued or historical notifications cannot be recalled by this change. The known financial message pattern is not a general content classifier. No global session or staff policy change, no GPS restriction, no notification history migration. Keep #115 open until real rollout and verification.

Reconcile only import and systemMessage changes in orders.ts with the current combined branch (#423); do not overwrite unrelated order work. No main/VPS/shared PR/manual CI changes.
