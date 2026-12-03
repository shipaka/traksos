# P12-07 — practical owner workspace package BI–BT

Continuation of BH, same isolated current-integration branch. Twelve related implementation items:
1. Bounded vehicle label projection from existing owned vehicle rows after canonical contract authorization.
2. Exact allowed ID set, deduplication, safe missing/malformed label behavior, no VIN/plate.
3. Re-read labels in the final fresh transaction; any ownership/label drift denies entire response.
4. Bound calendar route only enables labels; legacy optional registrar compatibility preserved.
5. Exact browser DTO accepts a consistent optional label field, never retains extras.
6. Moscow server-day presets: today, past 30, next 30, surrounding 61 days.
7. Kind/status filter on loaded rows only.
8. Loaded-result counters, filter reset, explicit no-match and truncation messages.
9. Existing approved Fleet classes, distinct loading state, preference root invalidation on re-confirm.
10. Mounted exact lease ingress checks duplicate sensitive headers, framing, media and target size before generic parser.
11. 4KiB actual readBody limit and decoded duplicate property rejection before authorization/budget/write.
12. Five label tests, five ingress tests, three filter/DTO tests; existing real HTTP acceptance extended with actual label and duplicate write denial.

No new legal data, role, ledger, source approval, active migration, notification or production activation. Labels are real brand/model only; a missing valid label renders the existing safe fallback. Same authorization/clock race remains after final transaction and before HTTP delivery. The ingress uses the existing HTTP server's body reader and does not provide slow-client/connection limits or reverse-proxy protection. Query target length and 4KiB body limits are proposed pilot policy. No other routes are affected. Real browser/Android acceptance and actual legal/document/vehicle-epoch sources remain required. Tests written but NOT executed/typechecked. Reconcile shared app.ts own import and parser hunks with parallel consultation/contact/staff branches; do not overwrite any of their routes. No CI/manual tests, main/VPS, PR or active DDL. Existing opt-in HTTP fixture still uses explicitly separate disposable DB.
