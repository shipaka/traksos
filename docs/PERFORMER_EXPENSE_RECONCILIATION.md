# Performer expense reconciliation — staged Q

Issue #341 / #354 P11-09. Builds on P, using existing performer ledger and optional personal expense register. No writes or new accounting rules.

- One SQL snapshot for live actor status, two independently grouped sources, current order access, total and bounded page. UNION ALL preserves entries without multiplying ledger movements by expense rows.
- Ledger posting date and expense date use the same half-open Moscow period; they are not the same as order completion or bank settlement dates.
- Current order groups expose only own assigned order UUID. Formerly linked unavailable groups are aggregated without identifiers. Unlinked rows are separate; an order deleted under ON DELETE SET NULL can be indistinguishable from an originally unlinked expense.
- Earnings are existing earning postings, not gross client payments or verified bank receipt. Refund charges, adjustments and payout postings are separate signed movements. Other ledger kinds are counted but not included in the partial difference.
- Earnings less known expenses is calculated only where both have recorded evidence. It excludes other movements, taxes, unrecorded expenses, and does not establish profit, cash receipt or payout balance. An empty expense set yields null, not zero. No automatic allocation of shared costs, reimbursement inference or duplicate expense posting.
- Existing opt-in expense registrar gains read-only reconciliation and expandable panel. Strict projection and exact integer validation, 30 rows per page (maximum 50); no whole-period total obtained by adding pages. Refresh after confirmed expense change.
- UUID display is temporary; use canonical public order number when reconciled. The partial difference definition and display wording require owner acceptance.

## Remaining release gates

Reconcile cumulative source with current main and #362/#445 (common root/cabinet paths), actual PostgreSQL query and indexes/volume, verify account and historical order policy, cache/response revocation, actual Web/APK acceptance, combined CI. Five new mocked-service/decoder cases authored, not run; real PG/HTTP tests must exercise multiple postings/costs per order, cross-actor denial, correction, reassignment, missing evidence, boundary dates and paging. Expense reimbursement/shared-cost allocation, actual profit and retention/deletion policy remain separate work. Default-off, no main/VPS/PR/active migration changes.
