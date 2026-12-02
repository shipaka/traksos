# P12-02 T9 — actual server composition, not application mount

Connects existing T2 lifecycle, T4 driver authority, T5 generation provider, T6 view,
T7 router and T8 durable budget. The composition registers real GET/POST handlers
only when explicitly enabled and only with real PostgreSQL and a supplied independent
verified-deployment gate. It is not invoked from app.ts. No always-true production
gate, role grants, registration change or substitute registry is introduced.

Result disclosure re-reads the exact current view via T6, or independently checks
the canonical lifecycle authority and complete bounded event history under the
common order lock. Exact actor, order, scope, assignment, request, contact, action,
revision and proposal expiry must match. A terminal revoke can return its historical
receipt without requiring a current non-revoked view. Old-epoch or former-membership
receipts are not exposed. The ACK means recorded event, not delivery or active consent.
A fresh check is only valid at its transaction boundary; the router cannot guarantee
authorization is unchanged between commit and network transmission.

## Integration next steps (#438/#439)

Reconcile the T5–T9 source delta onto current main, preserve the existing organization
membership/invitation pilot, and coordinate shared root/React/Android changes with
the cabinet integrator. This driver-only legacy owner/assigned-driver scope is not a
mechanic or accountant cabinet. Before actual opt-in, review and activate the
candidate SQL only in a disposable PG pilot, implement the independent deployment
gate (including restore and schema/writer fencing), pre-parser ingress and rate limits,
and test the actual HTTP/browser/Android path. Historical withdrawal, receipt retry
after transfer, data retention and masked delivery still need separate acceptance.

Status: CODED / COMPOSED, NOT MOUNTED / NOT VERIFIED / NOT MERGED.
Eight synthetic tests authored, not run or typechecked. No app root changes, CI,
active migration, main or production activation.
