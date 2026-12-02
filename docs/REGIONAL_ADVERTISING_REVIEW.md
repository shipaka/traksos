# Regional advertising spend and coverage — P11-18 (#354, #325, #324, #339)

Stage 1: isolated internal decision support, not a production feature. Reuse the canonical financial spend reconciliation, actual repair demand and eligible-provider availability sources; no second ledger or advertising registry. Existing advertising report #372/#379 and regional cohort #325 remain untouched.

## Input contract
- Each input must independently establish the same canonical repair region, service and completed UTC half-open interval. A trusted adapter must align regional local reporting periods and shifts before joining; guest IP region or advertising targeting alone is not repair geography.
- Spend: confirmed net advertising expense in integer kopecks, with refunds/adjustments reconciled and unallocated spend explicitly reported. Provider invoice totals cannot be duplicated over services or regions. Negative net totals are unsupported in this initial model and must be withheld.
- Demand: distinct real eligible orders; distinct orders with confirmed provider-absence failure; attributable order conversions under a fixed attribution policy; unknown attribution explicitly counted. Exclude demo, bots, duplicate requests and unsupported historical coverage. Conversion count is informational, not the causal effect of advertising.
- Availability: complete observed service/time slots and slots without any eligible available provider. Do not equate online status to availability or multiply multi-skilled providers. No data is not zero providers.
- No imputing missing evidence. Source adapters must establish completeness, freshness, deduplication, disjoint attribution, canonical IDs, consistent period cutoff and exact allocation. The domain helper trusts this internal evidence contract; never accept it directly from clients.
- Explicit policy thresholds are required; test values are illustrative, not approved defaults. Exact integer ratios use basis points. A joint signal recommends reviewing spend and coverage, not stopping ads, changing rates or automatically recruiting. No joint signal is not proof of adequate coverage.

## Remaining work
Map canonical source contracts and reconciliation semantics from the released regional cohort and advertising branches; validate provider observation history and attribution. Decide privacy and small-cell disclosure rules, policy thresholds, access control, and authorized read-only integration into the existing regional workspace. No arbitrary client-selected filters or external ad API writes. No routes, schema, UI, scheduler or production activation in this stage. No main/VPS changes. Seven regression scenarios authored; not executed/typechecked. Verify exact HEAD and integration in CI before release.
