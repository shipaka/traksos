# Realtime authorization deadlines (P12-19 / #115)

Candidate S7, extends S6 2dca798b8976001f33a7dc9daac99fd464d7ec37. Tests authored, not executed or typechecked.

## Existing gateway

- One monotonic deadline for the complete upgrade (default 10 seconds). Pending raw socket is destroyed on timeout. After every awaited credential or preview stage, stop if the transport is gone or the deadline elapsed. Late successful auth cannot register the socket.
- Periodic revalidation retains the existing 30-second cadence; each check has a provisional five-second deadline. At most one outstanding check per connection. Failure, timeout, scope change or preview expiry removes the connection from Hub immediately and stops its timers before initiating the policy close (1008). Late replies cannot reopen the connection.
- Initial, periodic and ping timer options are validated. Long preview timers are clamped to Node's timer maximum and rearm against the observed preview expiry. Socket errors detach routing and terminate the connection.
- Preserve ticket and legacy credential behavior from S6. No new endpoint, store, query or authorization policy.

## Verification to perform

Four additional actual loopback WebSocket scenarios with mocked auth and DB: stalled final handshake followed by success, stalled preview lookup with no subsequent session query, periodic timeout with no overlapping queries and ignored late success, healthy recurring auth. Run the existing realtimeHandshakeFence.test.ts after dependencies are installed. Eleven scenarios cumulative, not verified.

## Limits

These deadlines close transports; they do not cancel PostgreSQL work or enforce a process-wide connection/rate budget. A reconnect storm can still put pressure on the pool; test production-like latency, client backoff, 200-client load, DB statement/connection limits and infrastructure timeouts. Defaults are engineering candidates, not an approved SLA. A periodic check is not instantaneous revocation; a stale-authority window and already buffered events remain, and an event-loop stall delays timer callbacks. Validate real PG/ticket/preview behavior and Android compatibility before merge. No change to legacy URL rollout or reverse-proxy requirements under #115. No deployment or active CI run.
