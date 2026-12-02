# Realtime authorization admission (P12-19 / #115)

Candidate S8 extends S7 405d1bffc0d82a8b6f622ea2a060ac432167cd49. Tests authored, not executed or typechecked.

## Existing gateway integration

- Two independent non-queuing process-local admission lanes, provisionally four concurrent full handshakes and four concurrent periodic authorization checks. Each handshake lease spans ticket consumption or legacy authentication, preview read and final authorization.
- Excess upgrades are rejected before ticket consumption or any auth query. Existing connections whose periodic check cannot obtain capacity are detached and closed with code 1013. This is a conservative availability tradeoff, not a claim that the user has lost permission.
- A lease remains occupied until the actual asynchronous operation settles, including after a socket timeout or disconnect. A late release is idempotent and cannot increase capacity.
- The existing database pool has max=10. These defaults constrain this gateway's outstanding authorization workflows; they do not reserve actual database connections or cap other HTTP/background queries.

## Verification to perform

Three pure admission tests and two loopback gateway cases: reject excess handshakes without consuming tickets, hold timed-out admission until work settles, isolate periodic saturation from the handshake lane and fail closed. Sixteen authored tests cumulative across S6-S8. Run targeted tests and typecheck before integration.

## Limits and rollout

No cluster-wide quota, IP/rate limit, DB cancellation, shared HTTP ticket issuance protection, or guaranteed fair scheduling. Stalled DB promises can exhaust a lane until recovery; healthy established clients may be disconnected by synchronized periodic checks. Real PG 200-client load, reconnect storms, per-instance sizing, jitter/backoff and fairness must be assessed; tune provisional defaults before rollout. Existing legacy compatibility and #115 proxy-log gate remain. No main, VPS, active PR or CI changes.
