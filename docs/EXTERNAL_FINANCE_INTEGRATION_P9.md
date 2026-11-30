# P9-17 / P9-18 / P9-20 integration candidate

The existing Money screen contains an opt-in selected-service expense summary, anomaly comparison, and the separate manual scenario calculator. No changes to navigation, fees, payment permissions or accounting ledgers.

External expense read routes are disabled by default; EXTERNAL_FINANCE_READ_ENABLED=true is a proposed deployment gate, not permission to enable production. Sandbox is excluded, and each data request requires a live permanent admin plus explicit scope grants. The availability endpoint exposes only a capability flag. No import, grant, scan, alert mutation, or payment endpoint is mounted here.

Read-only scope inventory is limited to 100 authorized enabled scopes, no truncated result. Selected scopes use one entity/currency, UTC days and exclusive end. Internal platform ledger observations in the separate forecast screen use Moscow days; the two cannot be silently merged. No automatic transfer of selected expense totals into forecast assumptions, and no confirmed profit until canonical revenue and expense coverage are independently verified. Non-RUB amounts are shown in minor units, no invented conversion.

Before release: confirm canonical expense source and attribution policy, approved grants and thresholds, protected primary documents, bank reconciliation and whole-company inventory, CI on exact combined SHA, PostgreSQL and browser/Android verification. Alert case lifecycle remains internal, and queue #338 and notifications are not yet integrated. Do not enable the flag or deploy migrations before approval. No real data populated.
