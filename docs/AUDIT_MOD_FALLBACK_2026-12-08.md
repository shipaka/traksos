# #432 moderation and inaccessible case recovery
Audit 7529775360; claim 7529877201; updated base 481da214b3d976e418a83f2deb681681879a676e (merged #833).
- FALL-02: participant-only order context preflight; explicit retry or unlinked support with text preserved. Actual submission repeats existing ACL. No automatic ticket.
- FALL-05: courier detail distinguishes 403/404 unavailable from transient read error, with real queue exit.
- MOD-01/02: unknown counts not zero, retry for failed queue/case read, clear stale queue data.
- MOD-03: booking ID/status/need in existing staff case read and link to already authorized booking route; no financial permission changes. Staff booking action surface still requires separate UX audit.
- MOD-04: Russian labels for known status/decision; unknown marked as such.
- MOD-05: total alongside first 200 messages and explicit audited full-chat route.
- MOD-06: explicit page/total/urgent for 50 rows, deterministic order and legacy 200-row API compatibility. Pagination does not claim immutable snapshot during concurrent writes.
Existing server API tests and two existing real React Chromium regression suites extended (unavailable order/courier fallback). No local execution, real payments, production or ACL expansion. Reconcile #834/#838 and concurrent app.ts before final checks.
