# P12-07 — owner fleet vertical pilot (AW–BH)

Current integration branch, AV base 091d7464fb61924c15c4a74f8f1b18cf432cdb1e. Twelve implementation work items, grouped to avoid small commits and CI churn:

| ID | Implemented code |
|---|---|
| AW | Exact independent calendar capability: canonical owner/read authority, published snapshot revision, two bounded PG reads, Moscow day, opaque session/scope pseudonyms. |
| AX | Authenticated discovery endpoint shares the existing calendar durable actor/global admission budget, no new registry. |
| AY | Existing calendar GET optionally requires exact capability binding; rejects a different bearer before querying contracts, checks scope again under existing final fences. |
| AZ | Existing HTTP module composes five routes, distinct calendar capability key and consistent deployment identifier; validates collisions before mounting. |
| BA | Canonical composition retains all actual owner/session/membership functions and independent approval callbacks. |
| BB | Actual createApp mount, explicit non-production non-sandbox opt-in; no background worker startup or production caller. |
| BC | Existing profile feature hint only for root client, never authorization. Existing staff flags preserved; no registration/role changes. |
| BD | Existing Fleet screen mounts the new section using its approved CSS classes, no second garage or menu. |
| BE | Strict browser transport: same-origin HTTPS, bounded JSON streams, exact endpoints, no-store, no redirect, explicit requests. |
| BF | Memory-only workspace session/TTL, stale and ABA rejection, lifecycle/connection/fleet-event invalidation, independent preference discovery and existing editor. |
| BG | Reuse existing calendar view/lifecycle, server-day date range, loading/denied/expired/empty/unavailable states and explicit refresh. |
| BH | Five capability, five transport, four session regression cases and one opt-in real HTTP vertical scenario authored; integration handoff. |

The pilot root is wired in source, but not active on main/VPS or verified. The parent calendar proof is read-only and never authorizes preference writes. In this conservative pilot the settings section is visible only after a live calendar proof, and its own capability and intent remain independently required. A short proof TTL can require repeated explicit confirmation and may discard a draft. The UI intentionally shows generic vehicle labels until a canonical label-to-snapshot binding is integrated; no labels guessed from an unrelated legacy fleet snapshot. No automatic reminder dispatch, contract termination, payment, document disclosure or global role. The server binding is a scope fence, not a server-enforced presentation TTL; requests always reauthorize and recheck source revision. Same-origin HTTPS and focus are required by the existing client boundaries; actual Android/WebView origin/focus behavior must be checked.

## Acceptance

The real HTTP test uses the existing disposable setup/migrations and creates the five existing candidate DDL files in the separate test database. It seeds exactly synthetic approved document/publication/grant evidence, uses the real session, organization membership, contract snapshot, budget, capability, intent and preferences routes, exercises default off, unauthenticated/other actor/driver denial, separate calendar/preference gates and bindings, actual write and membership revocation. No actual legal provider or production data. The opt-in fixture resets public ONLY on the explicitly named local disposable DB; do not use port forwarding to any live system.

From server, provision a separate local database and run only when coordinated:

    TRAKSOS_LEASE_OWNER_HTTP_TEST=1 TEST_DATABASE_URL='postgresql://test_user:YOUR_LOCAL_TEST_PASSWORD@127.0.0.1:5432/traksos_lease_owner_http_test' node --import tsx --test --test-concurrency=1 test/fleetLeaseOwnerPilotHttp.test.ts

Other new tests can run in the normal test suite; none were run or typechecked in AW–BH. Existing AP/AS PG suites use their own separate local DB and separate flag. Skip is not pass.

## Integration and remaining blockers

Isolated app.ts import/Deps/router/profile/return hunks overlap neighboring #442/#444 and order-contact pilot only at shared root; reconcile these exact hunks on the then-current main, preserve their flags and routes. fleet.tsx insertion only. No main.tsx/api.ts/ui.tsx/auth/roles/migration changes. Production root remains off; explicit true in production or sandbox throws. Test root must await shutdown before closing DB. Before production: independent legal/vehicle/publication approval and grant-lifecycle providers, canonical label mapping, actual candidate SQL review and runtime ACL, mounted request ingress bounds/duplicate JSON keys, same-origin/proxy/CORS and real browser/APK acceptance, actual CI. No active migrations, PR or manual CI, no deployment, no automatic worker start. Status CODED / PILOT ROOT WIRED, NOT VERIFIED/MERGED/DEPLOYED.
