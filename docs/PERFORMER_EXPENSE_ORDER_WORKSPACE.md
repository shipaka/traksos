# Performer expense order workspace — staged P

Issue #341 / #354 P11-09. Builds on released expense export O; no separate registry, finance posting, tariff change or new role.

## User flow
- Existing optional expenses panel: date, category, actual amount, optional currently assigned order.
- Order options use the selected report period (Moscow creation date), 30 per page, stable descending date/UUID cursor. No automatic selection. A failed list does not prohibit recording a genuinely unlinked cost.
- Minimal option DTO: order UUID and creation date. Full UUID is a temporary label, not a new order number; replace with the canonical display number after schema/API reconciliation.
- Historical expense rows retain their link internally. The read projection hides order UUID when the order is no longer assigned to the performer, retaining a historical-link indicator. Such a row can be voided but its correction is disabled in this UI to avoid silently unlinking it. Existing database ON DELETE SET NULL remains unchanged; a deleted order cannot be distinguished from an originally unlinked expense under that schema.
- The existing mutation performs its independent assignment check under lock. A list result is not an authorization grant. Correction keeps the original row and does not change the ledger.
- Export remains a bounded JSON snapshot, with no order identifiers or personal customer data.

## Acceptance and rollout
1. Reconcile the stale cumulative branch with current main and #362/#445; preserve existing role/financial routes and approved navigation. Confirm orders.created_at timestamp semantics and query plan/index on realistic data.
2. Actual PostgreSQL/HTTP: two performers and customer, own and foreign orders, reassignment between list and save, same-date cursors, duplicates, role revocation, corrected/voided history, deleted order behavior, exact replay and no ledger writes. Pure decoder and mocked service contract tests have been authored only.
3. Browser and Android: current role/session change while loading, loading/error/empty states, pagination and selection, correction and explicit void, downloads; verify canonical order labels and existing route ACL. No claim that WebView download works.
4. Policy gates: retention/deletion/export, historical link lifecycle, cache/response revocation race, explicit correction policy after reassignment, report period/caps and user-facing labels. Historical mutation acknowledgements and retries still require lifecycle review.
5. Keep existing opt-in off until combined exact-head CI and acceptance. No VPS, main merge, manual CI, active migration or production activation from this stage.
