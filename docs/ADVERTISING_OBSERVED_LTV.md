# Observed acquisition cohort LTV (#355 P12-20 / #324 / #339)

This is the internal calculation stage extending the advertising channel
contracts from #372. No endpoint, provider, new financial registry, attribution
policy, prediction, or activation is introduced.

## Definitions and source contract

- Cohort: distinct eligible acquired customers in [cohortFrom, cohortToExclusive)
  UTC, partitioned by a single approved acquisition attribution policy.
  Direct and unknown are distinct; an unknown source is not inferred as direct.
  Exclude synthetic/test/bot/opt-out subjects according to the approved policy.
- Observation cutoff: observedToExclusive UTC. Include each cohort customer's
  confirmed canonical platform commission and signed adjustments/refunds up to
  the cutoff, from acquisition onward; no double counting of an order or
  adjustment across channels. Later adjustments appear in later snapshots;
  never rewrite a previously issued snapshot as if known then. Upstream must
  verify completeness of source history and financial reconciliation.
- Denominator: every acquired customer in the cohort, including those who have
  not paid. Paying customers are a separate count of distinct customers with
  confirmed payments during observation. A refunded payment may still count
  as a historic payment; the financial value is reduced by the actual reversal.
- Observed LTV here is net confirmed platform commission per acquired customer
  in RUB kopecks, not order turnover or a forecast of the customer's lifetime.
  Contribution is net commission less reconciled attributable variable costs
  (not total company profit or advertising spend). Ad spend remains separate
  in existing channel reporting. Cost classification requires approval.
- Coverage: complete means the source certifies the whole required scope.
  Partial/unavailable metrics are null, not zero; an absent bucket is not a
  zero bucket. Paying count requires complete acquisition and finance coverage.
  Zero acquired customers yields no per-customer average. Signed adjustments
  may produce negative net commission or contribution.
- Exact integers are stored as decimal strings; per-customer output is a
  decimal string in kopecks with four fractional places. Never sum rounded
  averages. The supplied dates and policy accompany the result. Cohorts with
  different observation lengths are not directly comparable; no extrapolation.

## Integration gates

The pure calculation does not prove upstream uniqueness, consent, attribution,
financial completeness or observation cutoff against the actual clock. Next:
bind canonical acquisition and reconciled commission/cost sources on a single
read-only PostgreSQL snapshot; require live admin ACL, approved date/policy
bounds, disclosure controls (including small-cell and cross-snapshot inference),
retention rules and explicit enablement. Do not bind the exact aggregates to a
public/export route. Compare equal observation ages only with an approved
cohort comparison design. Keep all existing tariff/payment and UI decisions.

Six synthetic regression scenarios authored; execution/typecheck and cumulative
CI are pending. No production data was accessed or changed.
