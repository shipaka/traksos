# Audit #432: finance, documents and fleet task draft
Base b31913c5e7bc4e12dd1066a50e1bf5c8eca4eeff; CLAIM 7529584045. Audit 7529360009 FIN-01–05, DOC-01–02 and 7529168976 FLEET-01.
- FIN-01 legacy payout list is read-only with canonical serviceFinance register link. No payment API changes. Existing canonical register remains responsible for verified bank reference/receipt and payout. Legacy browser regression now asserts there are no payout writes; account/error tests retained.
- FIN-02 distinct balance and ledger retries and no stale amount on errors.
- FIN-03 period form explains missing comparison date, allows clearing comparison and flags invalid dates; admin report filter counterpart remains unverified.
- FIN-04 zero entries is an explicit empty period, not nine zero figures.
- FIN-05 collapse/reopen preserves selected period, result and expanded groups, lazy mount.
- DOC-01 keyboard-native capture button with same hidden file picker and unchanged upload safeguards.
- DOC-02 only duplicate STO profile introduction hidden, not error/loading card.
- FLEET-01 collapse preserves mounted task form draft, remount on changed path/role/expected scope/token; existing task scope and submission fences retained.
Regression scripts extended: performer profile, verification photo and legacy payout. Added isolated real task-panel collapse/account-switch and scoped CSS regression; actual STO route failure still requires explicit real-browser recheck; no local CI or acceptance claimed. Reconcile #832/#834 base.tsx and shared other paths before merge. No ACL, payment policy, production, APK or hardware changes.