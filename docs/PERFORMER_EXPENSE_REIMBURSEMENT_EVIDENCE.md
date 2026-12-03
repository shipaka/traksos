# Performer expense reimbursement evidence — staged V

Issue #341 / #354 P11-09, linked #339. Main observed c2aae64e22ed281787a358e0f22e8b55a0aaa405 (#443 independently merged). Source branch remains isolated on older base.

## Canonical evidence boundary

Review of current main server/src/payments/service.ts (prepareWorkPayment, forOrder, ledger): work payment is an aggregate service amount with client fee/discount, receipt item "Работы по заявке"; no verified per-expense reimbursement item found in this path. Customer payment details are restricted to customer/staff; performer uses own ledger. A work payment or earning is not proof of material reimbursement or bank receipt. Do not infer the reimbursed portion by amount similarity, expense category, estimate, or presence of payment.

## Candidate read-only detail

- Live active actor, own active expense, direct link or latest saved allocation in a single SQL snapshot. Source amount/date and share conservation checked; unavailable target IDs masked, unlinked amount explicit.
- For accessible targets only, aggregate existing own performer postings by order (all recorded dates), including earning, refund charge and payout. Count earning entries linked to a work payment through exact payment ID and order ID. Never expose client payment total, customer identity, checkout or provider identifiers. No settlement status inference.
- Separate unknown confirmed reimbursement and optional estimate. No new financial records, no writes, no changes to expense totals, ledger or tax calculation. Context can recur across expenses and must never be summed between cards.
- Existing candidate allocation capability gates the expense-card detail; strict decoder, explicit open/refresh and mutation invalidation. Canonical display order numbers pending.

## Remaining work

Independent approved item-level evidence linking source expense, order, exact payment component and verified settlement/refund/partial allocation is necessary before any confirmed reimbursement; reconcile with #339/#107 and existing payment/ledger entries. No parallel ledger or recognition by self declaration. Validate provider/receipt policy, bank evidence, lifecycle and ACL, candidate schema readiness, actual PG/HTTP and browser/APK tests, performance/index plan and current-base integration. Five mocked/decoder scenarios authored, not run or typechecked. Root registrar not mounted, no migration, main, VPS, PR or CI changes.
