# Audit #432 — notices, courier, queues and help
Base b31913c5e7bc4e12dd1066a50e1bf5c8eca4eeff; CLAIM 7529232700.
Code candidate, not acceptance. No production changes. Source: audit #4 7527617668 items 1–5; audit #7 7527952756 items 2–5, 8, 9, 11, 13.
- Exact booking/insurance destinations; service verification carries service identity (legacy approved title supported), server role gates unchanged.
- Notification list restores cursor and row; pager before the list; failed read visible in toast and on return. No automatic write retry.
- Courier verifies once, clears code, rereads attempts even on failure; input disabled at zero; existing server limits unchanged. Active desktop link carries delivery ID; archived links explicitly say general support (no new authorization).
- Courier, support, moderation lists preserve account/role-scoped in-memory state when returning to the list. No persisted search data. Queue count describes all open cases. Help search no longer forces unrelated topics open; clear action.
- Regression tests cover routing and return scope/clearing; existing isolated Chromium tests extended for failed read + cursor/focus return and wrong code + courier history return. Browser acceptance still required on 320/568, 568/320 and 1440/900: real booking, policy, verification, old notice + failed read, incorrect courier code and zero attempts, active/archived support, filtered queue and history return, unmatched help. Check exact-head CI before merge; signed APK/device acceptance separate.
