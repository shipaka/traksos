# P12-19 — Transport session epoch (S5)

Related #355/#345/#107/#335; journal #278. Extends S1–S4 on an isolated
candidate, based on main 7d4afffb.

## Candidate implementation

The existing web transport in api.ts now binds async work to both the
captured bearer and an in-memory monotonic session epoch. The epoch
increments only when setToken changes the bearer. Setting the same
bearer idempotently preserves the current epoch.

- JSON responses, errors and connection notifications cannot be accepted
  from an earlier epoch, even if the bearer returns to its former value.
- A stale 401 cannot clear a later session with the same bearer.
- Private image reads check the epoch after headers and after the blob,
  before creating an object URL; stale network errors are rejected.
- Order fingerprint completion and successful POST acknowledgement cleanup
  require the originating epoch. No new automatic POST retry or changes to
  existing server idempotency.
- Existing token storage, HTTP status behavior, timeouts, WebSocket
  generation, approved UI, and routes are preserved.

Five additional synthetic browser scenarios in e2e/privateSessionIsolation.mjs:
A-B-A JSON, A-null-A 401, A-B-A image, A-null-A fingerprint, idempotent
same-token assignment positive control. S1–S5 total 30 authored cases.
No execution/typecheck/CI claimed.

## Integration boundaries

The epoch is not an authentication mechanism, persisted identity, or
organization authority. A server role or organization change that does not
change the local bearer needs an authoritative workspace invalidation
mechanism. This patch cannot cancel a mutation already sent, revoke a
previously created object URL, or clear a screen's independent cache.
Cross-tab event propagation is asynchronous; test the real SPA and native
bridge rather than assuming instantaneous global revocation.

ROAD-173-CONNECTIVITY-BIND (0e9dd528) contains caller-abort and token-change
event additions in api.ts but still uses bearer equality in HTTP/image
transport. Reconcile these narrow epoch hunks with that branch and
#300/#108/#311, retaining their independent behavior. Do not copy entire
historical files or replace the existing session module. No other branch,
app screen, CI workflow, server or deployment changed.

Run the existing server tests and synthetic browser suite, real full-SPA
role/workspace and Android WebView scenarios only in the coordinated
verification phase. No production data. No merge before mandatory CI
and acceptance.
