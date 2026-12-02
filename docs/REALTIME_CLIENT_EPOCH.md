# Realtime browser client generation fence (P12-19 / #115)

Candidate S10 extends S9 9ec78a5a949517c4a2e27339c7fc7e22ddd0dbb0. No tests run.

## Narrow change to the existing WebSocket section of api.ts

- Bind open/message/close callbacks to the exact current socket, generation and bearer. Check network and open state before dispatching messages and before every listener, including when a listener synchronously changes the session.
- Offline invalidates pending ticket requests and detaches the old socket before closing it. Online can start a fresh generation even when the bearer is unchanged. An old ticket result cannot create a socket in the new generation.
- Bind retry callback to its timer identity and generation; canceled stale callbacks cannot clear another timer. Repeated UI connect calls do not bypass the pending retry. Validate the server's 43-character base64url ticket before using it.
- Exponential reconnect backoff with bounded jitter (75–100% of 1–32 seconds) is retained across short-lived connections; reset after at least 15 seconds of connected lifetime or explicit session change. These thresholds are provisional. No legacy bearer fallback is introduced.
- Preserve the existing connection_restored event on current open, existing listeners, HTTP API and sandbox origin checks.

## Verification

Seven synthetic mobile Chromium scenarios in e2e/realtimeClientEpoch.mjs exercise the actual transpiled API module with mocked sockets, timers and fetch (no production access): old ticket after offline/online, replaced socket callbacks across and within generations, synchronous listener logout, obsolete retry, short-lived reconnection backoff, malformed ticket. Run from repo root with existing esbuild/Playwright dependencies. These are authored tests, not actual network/native device results.

## Integration and limits

Apply only the S10 WebSocket hunk to the reconciled S5/ROAD api.ts, not the entire historical file. The isolated branch still has historical HTTP token-equality checks; late ticket HTTP side effects across A-to-B-to-A need the S5 sessionEpoch fix in the combined candidate. Same-token organization/role changes require independent authoritative invalidation; network events are not permission changes. Already delivered events, asynchronous work initiated by listeners, pending HTTP requests and cross-tab notification delay are not canceled. A connection_restored hint is not proof of durable application state or permission; keep HTTP checks. Real Chromium/WebView/Android, network loss and 200-client load tests and exact combined CI remain. No rollout or main change.
