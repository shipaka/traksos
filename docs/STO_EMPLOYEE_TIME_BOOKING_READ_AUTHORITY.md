# P12-11 / T7 — Booking time read authority

T6 now accepts an explicit owner-bound effective grant window instead of a bare authorization boolean. T7 composes the existing T3/T4 accepted membership and booking grants; no additional permission table.

- Exact station, booking, actor and employee; current owner must have service role; caller is employee or current owner (owner requires live and authenticated service role). Active, nondeleted, non-preview users and current session. Existing employee stream transaction lock is required.
- Existing immutable accepted membership/assignment rows are locked, owner-bound, nonrevoked and intersected from the later of acceptance/start to the earlier expiry. Assignment acceptance cannot predate membership acceptance. Database clock and session are checked before/after mandatory independent disclosure policy. No synthetic write command and no implicit disclosure from a valid work grant.
- Policy must explicitly permit historical work and the employee-wide optimistic revision in the exact ownership and accepted-grant epoch. The actual canonical policy provider is still required; no allow-all implementation supplied. Existing inactive T4 ownership invalidation trigger and grant immutability must be installed and verified before enabling.
- T6 additionally rejects booking events and correction intervals outside the accepted historical window, including evidence superseded by later corrections. Final grant owner/window and monotonic clock must match. Whole stream still validates revision/overlap; other bookings are never returned. Fixed prior double-escaped numeric stats regex.
- Conservative decision: expired/revoked grants deny historical reads, even for current owner; no renewal or delegated supervisor access. Historical retention/read-after-expiry policy needs approval. Stream revision discloses activity count and requires explicit policy. Locking does not establish atomic HTTP delivery.
- Next: real historical disclosure policy, ownership/role ABA and PG lock/privilege review, route wiring with mandatory budget, cabinet state, integrated tests. No active migrations/app/UI/main/VPS/PR/manual CI.

Seven additional synthetic cases authored (two T6 and five T7); not executed or typechecked.
