# Audit #432 — reconciliation: queues, dispatcher and referrals
Base b31913c5e7bc4e12dd1066a50e1bf5c8eca4eeff; original CLAIM 7529232700, reconciliation CLAIM 7529546477.
Old head e95d831d duplicated ten earlier-claimed criteria of #834; those changes and their tests were restored to base, not merged. #834 remains canonical for notification/courier/help. Do not count duplicate criteria twice.
Unique candidate:
- Audit 7527952756 #8,#9,#10,#11: scoped support/moderation/dispatch return with query/page/focus, honest open-case count.
- Audit 7529507624 DISP-01–05: owner approval separate from search, visible number and service search, stale admin results hidden and retry, statistics period controls remain on failure, actual distribution settings disclosure.
- REF-01,03,04: exact points display, referral page/group return from economics, foreign invite explanation for already signed-in account. REF-02 PARTIAL: pagination moved above rows and explicit current-page name search; cross-page server search not implemented.
- DISP-06–08, REF-05 OPEN, not claimed implemented. No server ACL, payment, notification or production changes.
- Regression tests: pure dispatch/search/points/navigation scope. Existing CI must be green on exact final head; isolated real-browser checks still needed for all UI criteria (320/568, 568/320, 1440/900), including moderator/admin paths, stale 503 and referral page return. No signed APK/device acceptance claimed.
