# P12-02 large vertical integration batch T10–T15

## Source and actual entrypoints

T5–T9 frozen source 350a532ef541a6c2b540dfada8cd3365384db681 was reconciled on
main f68f4d05fc6e9093bd3dba35b1afb2c2a2b25939. Exact tree comparison: 21 source
paths, 19 additions and 2 modifications with unchanged original main blobs.
The original branch is frozen; integrate the current-base sibling once.

The real createApp root now accepts an explicit disposable PG pilot configuration
with expected database identity, fresh run marker, exact generation function source
digest, independent caps and key. It is not enabled by the production entrypoint,
environment flag or public request. Production and sandbox instance reject opt-in.
A limited profile capability is advertised only to eligible personal-account
roles. The following are actual mounted handlers when this test configuration
is supplied, not a second registry:

- GET/POST /api/orders/:id/contact-driver: current driver-only consent and exact command.
- GET /api/me/contact-driver-invitations: own current invited driver slots, with
  order number only, no owner contact, vehicle/address, financial, message or photo
  data. This supports owner-created orders without widening the established general
  order ACL. No historical invitation list or generic order detail hyperlink.

The existing order screen contains the owner/creator driver contact panel only for
accepted/en_route client orders; existing driver order list contains the separate
inbox. Same React build for desktop/mobile/Android WebView. No public registration
change, new role, duplicate fleet organization, or redesign of approved screens.

## Ingress, read and action semantics

Body is bounded before parsing. Duplicate sensitive headers, compressed content,
GET bodies, duplicate decoded JSON keys, nested payloads, prototype keys and
malformed/nonfinite scalar values are denied. Existing T2 strict schema then checks
actual fields. General application routes retain their own parser.

Inbox has independent durable global/actor/session fixed-minute counters, with a
bounded 25 candidate list; sorted common per-order locks and current session,
complete history, scope and participant checks before response. It returns no
partial positive result on corrupt/overflow or changed candidate list. Historical
proposals may exhaust the conservative candidate limit; a retention/active index
design is still required. One multi-order transaction can contend with ordinary
operations; load/lock timeout calibration is mandatory.

UI validates minimal server DTO and exact ACK, not only a local role or HTTP 200.
No local/session storage of invitation, scope or pending command. Auth generation,
visibility, order events and refresh invalidate stale view; no offline write.
On ambiguous network/503 response, the exact request remains in current page
memory for explicit retry under identical scope; no new request is generated
automatically. A page reload/session change loses this temporary retry option.
The current state may be refreshed without proving the old receipt. Accepted/
revoked labels are consent only, not a call or notification delivery promise.
The provisional UI offers 1 hour, 24 hours (default), or 7 days; server policy
still bounds proposals to 30 days. Product owner to approve durations and labels.

## Disposable DB acceptance procedure

The real HTTP test uses the established TEST_DB helper, refuses a non-test/pilot
database name, prepares canonical owner/driver/vehicle/order using current app,
then applies the inactive candidate SQL files in the disposable database only.
It builds independent expected function-source hash from candidate SQL and inserts
a fresh random marker. It creates a second actual createApp handler with explicit
pilot config. It checks full invitation/accept/revoke/retry, owner/driver controls,
no generic order access, foreign scope and role denial, duplicate-key rejection,
assignment transfer/return and gate invalidation. It also exercises simultaneous competing proposals, exact concurrent replay, durable atomic withdrawal reservation and session revocation. Existing HTTP routes retain ACL. Separate inbox fixtures cover complete/expired/old history, overflow, role and final scope denial, and atomic counter rollback.

Candidate DDL is NOT in server/migrations. Readiness is an isolated catalog and
identity check, not production schema/ACL/restore certification. Disposable test
DB owner may have broad privileges; runtime production role must be separate and
cannot control generation function, sequence, triggers, markers, budgets or
event history. Fresh marker does not itself solve stale backup/failover revival.
Real production deployment requires independent external fencing, exact full DDL
and all authority writers reviewed, sequence/trigger ACL and replication policy,
cleanup/retention, tested primary connection and bounded DB waits, actual release
approval and user consent policy. No production cap values selected.

## Handoff / review status

CODED / MOUNTED IN EXPLICIT DISPOSABLE APP CONFIGURATION (source wiring only).
NOT VERIFIED / NOT MERGED / NOT DEPLOYED. Actual HTTP test and model/ingress/catalog
tests authored, not run/typechecked; browser and APK visual/access acceptance
remain. No live call, masked phone routing, notifications, payment data, mechanic
or payer contact authority. Historical withdrawal after transfer remains outside
this driver-only pilot. Keep #442/#444 exact CI heads intact; reconcile narrow
app.ts and client/order.tsx anchors onto latest main before combined CI, preserving
staff route/profile flags. No new PR or manual CI in this stage. No main/VPS change.
