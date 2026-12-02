# Confirmed realtime profile scope (P12-19 / #115)

Candidate S11 extends S10 b780ccc75bff859465ca8d8cac66a61a6be59a3a.

## Root and transport binding

- Root profile publication computes a local reconnect key from confirmed user ID, owner ID and normalized roles. Different profile authority invalidates old realtime synchronously before publishing React state. Role order alone does not reconnect; switching a visual cabinet is not a permission grant.
- Root opts into managed realtime, initially paused. The committed profile effect may resume only its exact current confirmed profile, bearer and local confirmation epoch, with network available. Standalone transport callers retain their existing behavior until the root opts in.
- Token replacement or network loss advances the local confirmation epoch, pauses managed realtime and invalidates pending socket attempts. Root reload checks its existing request sequence, bearer and this epoch. Late profile effects or responses cannot resume a previous epoch. The cached offline navigation identity never confirms realtime.
- Existing native push setup, routes, HTTP endpoint contracts and approved visual layout are not changed. The previous socket's callbacks remain fenced by S10.

## Verification to perform

Four pure profile-key tests in server/test/realtimeProfileScope.test.ts and three added synthetic browser API-module tests in e2e/realtimeClientEpoch.mjs. They cover changed roles/employer, role ordering, invalid/unconfirmed profiles, managed scope pause, same-token offline recovery and bearer ABA invalidation. Total 36 authored scenarios across S6–S11. None executed or typechecked. These tests do not mount the React root; real React effect ordering/StrictMode, stale /api/me, cross-tab changes and WebView lifecycle need combined integration coverage.

## Limits and integration

This is client-side invalidation, not an authoritative organization-membership grant. The gateway still authenticates the real session; actual server-side role/membership checks and HTTP authorization remain mandatory. A server-side scope change cannot be detected locally before the next confirmed profile or server recheck. Same-token changes to permissions outside ID/owner/roles are not covered. The new local epoch protects root publication but does not replace S5 HTTP response/401 ABA protection. Offline epoch invalidation may defer profile publication until the online refresh and re-confirmation. Real reconnection behavior, including managed backoff reset on renewed profile, requires load and Android/browser testing.

Integrate only the S10/S11 realtime and token-change hunks in api.ts alongside the already reconciled S5/ROAD HTTP changes; reconcile the exact main.tsx hunks separately. No production config, migration, main, VPS or shared PR change. No manual CI run.
