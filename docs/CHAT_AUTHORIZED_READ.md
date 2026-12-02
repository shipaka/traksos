# Authorized chat refresh (P12-19 / #115)

Candidate S13 extends S12 f50d06569aa056eb73266d3b341f36c1291a359e.

## Integration in the existing order chat

The client requests hints=1 and treats both the legacy chat payload and new chat_hint/chat_push events as invalidations for the matching order. Reconnection also refreshes. The actual existing GET /api/orders/:id/messages?after=N rechecks access and applies role-specific redaction. No WebSocket chat body is appended to the UI; successful sends also request authoritative history rather than appending the POST result. Existing composer and card layout retained.

One running refresh and one coalesced follow-up per mounted binding, default delay 250 ms, no automatic retry after failure. The endpoint returns at most 500 ascending messages; read up to 5,000, with an extra probe at the boundary, strict advancing IDs and no silent partial history. Each page uses the existing authorized endpoint. A failed page clears history/participants/quick replies rather than displaying incomplete data. Unread count tracks the last observed message ID rather than array length.

The managed confirmed profile generation from S11 is required for chat reads. Scope invalidation emits a local event; the chat remounts on binding changes, and stale async callbacks are fenced. Offline or unconfirmed scope cannot start a read. POST access denial retires pending reads and clears content; own send is not automatically replayed.

## Verification and release gates

Eight authored pure/controller tests (50 cumulative S6–S13), not executed or typechecked. Need real browser/React/WebView/Android integration for render ordering, unread, own send, archive, reconnect, role change and simultaneous denial. The new client's query option is backward-compatible with the observed old gateway ignoring unrecognized query params; installed older APKs still receive legacy content. Audit other chat consumers in combined code before enabling rollout; full repository code search was not available. No push/GPS changes.

The 5,000-message cap and 250ms delay are provisional. Long histories fail closed with an error; a dedicated paged UI and retention policy may be required. Multiple pages are not one database snapshot. Coalescing is per mount, not a process-wide quota, and an old HTTP request is not canceled by disposal. Legacy HTTP ABA/401 side effects require S5 combined transport; no organization-level authorization or immediate revocation is claimed. Reconcile only exact api.ts/order.tsx hunks with combined S5/ROAD/root changes. No main/VPS/PR/manual CI changes.
