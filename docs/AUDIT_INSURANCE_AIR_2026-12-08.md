# #432 insurance and Air audit
Audit 7529507624; CLAIM 7529685960; base b31913c5e7bc4e12dd1066a50e1bf5c8eca4eeff.
- INS-01 partial: case-specific text guidance for protected document transfer via assigned agent; client upload contract remains absent.
- INS-02 coded: client, agent, system, current viewer and former/other participant labels, no contact data.
- INS-03 coded: beforeunload + back-link confirmation and visible unsaved offer warning; no private data in persistent browser storage.
- INS-04 coded as explicit supported contact path and limitation; versioned quote edits/withdrawal not implemented.
- INS-05 coded: terminal status suppresses action buttons and stale stage panels, archive stays read-only on cancelled/rejected; completed policy chat remains allowed by existing API.
- INS-06 partial: client choice and messages insert generic inbox alerts in same transaction, exact case metadata; #834 notification destination integration and real network/device acceptance outstanding.
- AIR-01 coded: explicit Club entry to existing shared room with honest availability message.
- AIR-02 coded: public privacy reminder preserved, working retry/composer before log and explanatory controls after.
- AIR-03 coded: confirm before losing unsent draft on all private support links (no auto-send or browser persistence).
- AIR-04 coded: manual retry success restores focus to live log.
Existing backend and browser regressions extended. CI and acceptance pending, no live publication, policy, document upload, payment, production, or ACL expansion. Reconcile shared main.tsx/guestCatalog.ts and notification changes before integration.

## Consolidation with #844 (claim 7529821311)
Keep transaction-bound notices and Club route from #845, absorb #844 correction action/focus, Air retry composer focus and cancelled-navigation regression, and beforeunload warning. FALL-03/04: retry case GET in-place, infer safe partner/staff back route from active mode while data unavailable; browser 503→retry regression added. No automatic write retries. INS-01/03/06 and versioned requote remain limited as documented; no persistent private drafts. #844 app.ts notification changes intentionally excluded to avoid duplicate notices. Fresh exact-head CI required.
