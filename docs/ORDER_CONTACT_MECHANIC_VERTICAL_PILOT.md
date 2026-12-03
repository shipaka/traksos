# P12-02 T17–T23: technical contact inside the existing fleet workspace

This is a continuation of the current-base driver vertical branch, not a new
membership system. #345 and #439 remain authoritative for staff assignment.
The owner selects an eligible mechanic for an existing order's technical
contact. The employee keeps a personal account; a vehicle scope is necessary
but not sufficient to receive a contact invitation. Explicit invitation and
acceptance are required. No financial, document, general order, or call
privilege is implied.

## Scope and rollout

- Existing fleet_organizations, fleet_organization_memberships and
  fleet_organization_vehicle_scopes provide the canonical pilot relationship.
  Only the unique current owner organization is supported; no multi-company
  automatic selection. Maximum 20 currently scoped mechanics.
- Inactive SQL extends the same sequence-backed generation model to those
  three tables. Each row uses a database-owned monotonically allocated
  generation. A role-specific SHA-256 epoch commits to the actual locked
  order/vehicle/owner/account generations, organization/member/grant IDs,
  all currently scoped accounts and historical generation watermarks.
  Choosing different mechanics cannot create distinct slots. Driver and
  mechanic epochs are distinct namespaces and share the existing consent
  event table and per-order advisory lock. No payer scope is enabled.
- All grant history is retained during the pilot. Physical deletion, history
  compaction, direct identity reparenting, cross-organization writers,
  replication/restore and schema-owner access require independent production
  review. The pilot readiness gate checks disposable DB identity and marker,
  base generation catalog, mechanic generation trigger/source, constraints
  and active trigger ordering. It does NOT certify production ACL or failover.
- Current order stages accepted/en_route/arrived/working and roadside services
  only. Existing root generation rules may invalidate contact on transition
  beyond en_route; fresh consent then required. This is a conservative pilot
  decision, not a product-approved lifetime extension. Withdrawal after
  historical scope/organization loss is not exposed here; old consent cannot
  be used with the current epoch.

## Real integration paths

Explicit non-production createApp option orderContactMechanicPilot requires
the existing fleetStaffPilotEnabled flag and actual PostgreSQL. It is not
called from the production entrypoint or enabled in sandbox instances. No
active migration, new public role, duplicate fleet menu or new organization
registry. Three actual handler registrations:

- GET /api/orders/:id/contact-mechanic: owner candidate selection or addressed
  mechanic's own invitation. No list of other employees for a mechanic.
- POST /api/orders/:id/contact-mechanic: existing strict T2 command with
  role=mechanic, exact epoch, target, request and revision. Existing ingress
  parser rejects duplicate decoded JSON keys and bounded 4 KiB input.
- GET /api/me/contact-mechanic-invitations: current employee's narrow list,
  order number and invitation only. No link to general order, payment,
  photos, chat, addresses, client or phone data.

Independent durable rate-limit lanes use the existing counter table, not a
parallel registry. The inbox uses global/actor/session scopes; per-order
operations also use actor/order. Cap values explicit; no production defaults.
Current membership, scope and session are checked before the reservation and
again under canonical order locks. Complete bounded history and exact receipt
checks prevent role-slot duplication and disclosure of a stale result. The mechanic adapter reserves history capacity for a terminal withdrawal and rejects new operations before dispatch if the exact actor, target or epoch changed. The shared driver writer and broader multi-role retention still require harmonized history bounds. A
failed response after dispatch can be an ambiguous commit. Fixed windows
permit boundary bursts; lock contention, retention and attack load remain
acceptance subjects. A 404 may conservatively hide an unavailable view.
No push or masked-call delivery has been wired; acceptance is not evidence
of contact delivery.

## User interface

Existing Order screen receives a conditional owner technical contact panel.
Existing FleetStaffPilot workspace receives a conditional mechanic invitation
panel in the real staff view, without new public role or registration entry.
Both use narrow DTO validation, selected mechanic, consent expiry, explicit
accept/revoke and session-bound exact-request retry. Provisional durations:
1 hour, 24 hours default, 7 days. The staff workspace periodically remounts on
authorization refresh; pending in-memory retry may disappear on that remount
or account change. No persisted private command or automatic new request.
A refreshed state does not establish a lost receipt. Browser and Android
visual/interaction acceptance still required.

## Acceptance and integration handoff

The actual disposable HTTP scenario prepares two mechanics through real
fleet staff invite/accept/grant handlers, creates real order and driver fixture,
applies inactive SQL to the test DB only, constructs explicit isolated app
config and checks candidate selection, concurrent proposals, role separation,
exact replay, narrow inbox, generic order/finance/chat/photo denials, revoke
and regrant ABA, account stability and generation gate failure.
Additional authority, view and UI model cases are authored, not run.
No production cap/duration selection, no legal cutover, payer authority,
notification, masked telephony provider or historical withdrawal implemented.
Reconcile narrow app.ts/order.tsx/fleetStaffPilot.tsx anchors with #442/#444
and current main; preserve exact other PR heads. Combined CI, real PG/browser/
APK acceptance and production gate approval required. No manual CI started,
no main/VPS changes. Status CODED / PILOT ROOT AND UI WIRED / NOT VERIFIED.
