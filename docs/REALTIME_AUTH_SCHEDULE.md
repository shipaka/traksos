# Realtime periodic authorization scheduling (P12-19 / #115)

Candidate S9 extends S8 3a69a99dda14ab8adc76ae397a7f7151cc2704b9. Tests authored, not executed or typechecked.

## Existing gateway integration

- Each periodic authorization cycle is scheduled with early-only randomized spread. The default 30-second interval becomes 24–30 seconds; small configured periods use at most one fifth of their interval as spread. No cycle is intentionally postponed beyond its normal scheduled due time.
- The next cycle is anchored to the prior scheduled due time rather than query completion. If a cycle has overrun that point, schedule at most one next check instead of replaying missed checks.
- Short periodic admission contention may retry through the same single per-socket timer, using a randomized 25–75 ms delay capped at the remaining busy window. The provisional busy window is 250 ms from the original due time. A delayed callback cannot admit a waiting check after that window.
- The absolute authorization deadline is still the original due time plus the configured auth timeout. Neither contention nor retry extends it. Fail closed on expired deadline, prolonged contention, invalid authority or auth failure. S8 actual-work leases and S7 late-result/close fences remain unchanged.
- No new global work queue, parallel authorization query or storage. The existing separate handshake lane remains unchanged.

## Verification to perform

Four pure schedule tests and two loopback scenarios: short contention recovery after the previous disconnected socket's actual auth work settles, and persistent contention without an additional query. Existing loopback fixtures use zero spread and zero busy wait unless explicitly testing the new policy. Twenty-two scenarios cumulative; none executed or typechecked.

## Limits

These provisional defaults smooth bursts but do not guarantee fairness or sufficient throughput. Earlier checks may increase the average auth rate. Busy sockets each retain one bounded retry timer; capacity is process-local, not distributed. Timer callbacks can run late during event-loop stalls; the deadline is checked on wake but cannot remove the stall itself. Validate real PostgreSQL latency, 200-client load, reconnect waves, synchronized deadlines and mobile/browser compatibility before adopting limits. No immediate revocation, actual database cancellation, deployment or CI result claimed. Main and shared integration branches untouched.
