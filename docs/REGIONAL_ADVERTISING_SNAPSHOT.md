# Regional advertising snapshot gate — P11-18, stage 2

Internal, default-off read-only composition over the stage 1 domain projection. No new ledger, source registry or HTTP endpoint. The caller must supply a server-approved fixed region/service/window, policy identifier and thresholds, and three trusted adapters. PostgreSQL repeatable-read read-only transaction, database transaction clock, live account ACL before reading and a fresh account ACL statement after returning from the transaction. Neither check substitutes for a session/permission and disclosure gate at the eventual endpoint.

## Existing source compatibility
| Existing component | Limitation | Permitted evidence |
| --- | --- | --- |
| #372 at e58d0ca8, advertisingChannelSource/Report | Campaign buckets, UTC week, no canonical repair-region/service allocation | campaign_only / partial |
| #325 opsOrderCohortRead and regionalOrderCohort | Retained creation cohort and current state, historical demo/test provenance not confirmed; no attributable conversion ledger | retained_creation_cohort / partial |
| #325 regionalPointSupplyHistory / regionalDemandAdminReport | Fixed-point samples, explicitly partial, not region-wide eligible coverage or shift-matched availability | fixed_point_supply / partial |

These are compatibility classifications, not implemented production readers. Do not copy totals from these reports into a regional result or translate campaign targeting/IP geography into repair location. Complete source envelopes require the corresponding exact kind, matching UTC interval/region/service/policy/currency/transaction timestamp, source revision label and strict metrics. Currency amounts arrive as exact decimal kopeck strings; values outside safe integer range are rejected without rounding. Partial or unavailable envelopes contain no metrics. Malformed or mismatched envelopes and source exceptions fail rather than report zero. A source revision is provenance metadata, not proof of completeness or authorization.

## Integration gates
- Authoritative cost allocation across regions/services without double counting, reconciled adjustments and one approved attribution policy. Establish historical exclusions and distinct real repair orders; distinguish measured absence from nonresponse/withdrawal and incomplete observations.
- Authoritative region-wide service availability observation design; fixed-point history is not sufficient. Align completed windows and actual dispatch eligibility without inferring headcounts.
- Actual source adapters, source lineage validation and approved policy (including current-state vs frozen cohorts), production environment verification, session-level authorization and independently reviewed privacy/disclosure policy. Exact values are internal only; no direct UI/export. No new campaign actions, automatic recruitment or pricing.
- Six mocked regression scenarios authored, not run or typechecked. Real disposable PostgreSQL transaction isolation, ACL races, source consistency and eventual cabinet/Android acceptance remain required. No manual CI, main or VPS change.
