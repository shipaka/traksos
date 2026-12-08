# #432 — AUTH / SHOP audit 09 (08.12.2026)
Source: https://github.com/shipaka/traksos/issues/432#issuecomment-7529168976
Claim: https://github.com/shipaka/traksos/issues/432#issuecomment-7529217000
Base: b31913c5e7bc4e12dd1066a50e1bf5c8eca4eeff

- AUTH-01: explicit resend with 60-second advisory UI cooldown on successful send or server too_often; server remains authority, no automatic SMS.
- AUTH-02: persistent wrong-code error, aria association, focus and retained input.
- AUTH-03: 128-character limit on password forms; new passwords retain minimum 10.
- AUTH-04: recovery uses existing #/reset route; only phone carried once through existing session transition, never SMS code/password.
- AUTH-05: neutral public SMS rejection message, existing provider category logging kept, request ID and guest support visible. No SMS provider or quota changes.
- SHOP-01 PARTIAL: guest and garage links no longer imply an open catalogue; real availability is read only after authentication. Remaining: status on all authenticated role menu entry points (no public availability API added).
- SHOP-02: disabled catalog status and purchase history first, no promotional hero before it.
- SHOP-03: distinguish completed missing-vehicle read from pending/error; manual retry and garage link.
- SHOP-04: closed catalogue does not advertise search; vehicle-specific history and garage link.
- SHOP-05: history identifies authorized vehicle; direct return to truck or trailer card via existing garage route, with card scroll and archive visibility only for an authorized owner. Do not expose private details across account switches.

Browser regression extensions: e2e/auth-overlay.mjs (intercept synthetic SMS endpoints, including mixed-version provider error; no live SMS), e2e/auth-session-transition-hardening-20261124.mjs (canonical recovery route, stale response cancellation unchanged) and e2e/shop-client-session-reliability-20261124.mjs (actual React, synthetic API). Not executed at coding time; exact-head CI and actual APK/production acceptance remain separate. No live orders, payments, production deployment or new auth policy.

## SHOP-01 supplement (pending CI)
Adds a minimal public boolean availability endpoint, conservative unknown state, role navigation and garage status, and a guest browser regression. This supplement is stacked on PR #833 exact head; do not merge or trigger a duplicate full check while that candidate is running. Reconcile with current main and obtain fresh required checks before merge. No permission changes or live actions.
