# P12-02 T7 — driver contact HTTP candidate

Default-off, unmounted registrar for GET and POST /api/orders/:id/contact-driver.
Uses the actual Router and AuthService bearer contract (43-character base64url token,
SHA-256 session binding). The authenticated actor comes from the live session, not a
body field. Exact owner/driver role and path binding; no query options or contact search.
T6 provides the current view; T2 records the command; only the driver role is supported.

The POST carries the exact existing T2 command, including orderId, scopeEpoch,
assignmentId, requestId, contactId, role=driver, action and expectedRevision, plus
expiresAt only for propose. Responses expose an exact validated T6 DTO or the exact
historical T2 receipt; neither grants document/payment rights or proves delivery.
A 503 after command dispatch can mean committed but acknowledgement unavailable.
Never create a new request ID as a blind retry. Refresh current state and reconcile
the original request; a 409 signals conflict, not a new successful operation.

## Required before release

- Compose actual T2/T4/T5/T6 services and independent live admission/disclosure policy.
  The latter must deny demo/preview, enforce current scope, and check exact receipt
  provenance after revoke; a current visible slot alone is not receipt authorization.
- Durable per-actor/session/order and global admission across processes, with independent
  withdrawal capacity, not a local counter. Deny by default when unavailable.
- Body size check here is after router parsing; enforce the 4 KiB limit before parsing
  at the actual ingress, including duplicate header and JSON-key handling.
- T5 database rollout, trigger and restore fencing; test canonical transaction lock
  ordering, stale authority, postcommit/reply races, lost responses and session revocation.
- Actual UI, masked delivery, mechanic/payer scope, privacy and retention policy remain.
- Nine synthetic handler tests written, not run or typechecked. No app mounting, production
  API, migration, payment, notification or deployment change.
