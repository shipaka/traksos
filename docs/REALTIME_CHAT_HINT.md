# Opt-in realtime chat invalidation (P12-19 / #115)

Candidate S12 extends S11 04f94e6e9daf06877b270950e31f56d334e64518.

## Observed contract and migration

The actual chat service and system-message producer currently publish the full chat record through Hub. The existing AccountOrderChat appends that record directly. Removing the payload for all clients today would break live chat on installed APKs. The gateway now supports exactly one explicit query capability hints=1; absent capability retains legacy behavior, duplicate/unknown capability rejects the upgrade before auth. For opted-in sockets only, Hub projects type=chat to {type:'chat_hint',orderId}, accepting a canonical UUID only. It copies no body, sender, attachment, or other message fields. Invalid chat payload is dropped for opted-in sockets. Other event contracts, recipients, persisted inbox, push delivery and GPS are unchanged.

## Next integration

Update AccountOrderChat to treat chat_hint and legacy chat as invalidation and re-read the existing permission-checked GET /api/orders/:id/messages. Coalesce pending reads, fence stale scope/session/order and clear on denial; verify unread counts, own sends, reconnect and history. Only then enable hints=1 on the new client and validate actual deployed server support; older clients remain compatible until approved retirement. A hint is not permission or delivery confirmation.

## Verification and limitations

Four pure/Hub and two real loopback gateway scenarios authored, not run or typechecked (42 cumulative across S6–S12). The actual production server and installed apps are unchanged. Test mock ticket consumption is not proof of PG ticket uniqueness. No new recipient ACL, no immediate revocation, no suppression of legacy full content, push preview or location payload; keep #115 open. Existing test-only Hub.log retains producer events. No universal metadata-only guarantee. Confirm mobile compatibility and real authorization tests before removing legacy payload. No main/VPS/PR/manual CI changes.
