# Native notification routing — audit #432
Claim 7529746861; audit 7529507624 NATIVE-01–03.
- NATIVE-01: an exact allowlisted native notification hash survives password login; no navigation hint persisted and protected reads keep existing server checks. Registration/recovery route transitions are not addressed.
- NATIVE-02: explicit UUID routes for ticket, ECU handoff, order, booking and shop order. Exact buyer and courier lookup reuse existing live ACLs. Admin shop notice links to the existing register, not a new order detail. Generic requestId is ambiguous and falls back to inbox. No external URL, no role or payment change.
- NATIVE-03: one UUID per received normal notification, unique PendingIntent data URI and notification tag. No accidental replacement by a different event. Transport duplicates are not deduplicated.
- No real push sent. Signed APK/physical-device acceptance pending. #839 remains separate; no edits to MainActivity or orderPhotos here. Reconcile app/main/login/shop paths with active PRs before merging.
