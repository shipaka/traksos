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


## Internal snapshot composition (second stage, 30 November)

`AdvertisingObservedLtvReport` enforces server-configured policy ID, earliest
cohort date, maximum cohort span and lookback, completed UTC observation days
(no future cutoff), and a permanent active administrator at the start of
a read-only repeatable-read PostgreSQL transaction. All source slices share
that transaction and immutable scope. The service is internal and unmounted;
the caller must authenticate the session, and a later presentation boundary
must account for revocation during a read.

`composeObservedLtvSource` accepts four trusted readers: campaign registry,
acquisition, confirmed net commission with distinct paying customers, and
optional attributable variable costs. Scope and schema are checked per slice.
Only the acquisition slice may establish buckets; orphan finance or cost rows,
duplicate buckets, unregistered campaigns and inconsistent coverage fail the
report. Missing finance/cost rows remain unavailable, never zero. A missing
cost provider does not prevent the net commission calculation. Partial
acquisition prevents a paying-customer count or per-customer average.

The source contract is not evidence that these readers exist in production.
The earlier advertising channel aggregates are event-period aggregates, not
cohort attribution, and cannot be reused as LTV inputs without verified
customer-cohort linkage. No raw customer IDs are exposed by this layer.
Implementation of trusted canonical ledger/cohort readers, consent and
historical linkage, financial reconciliation, disclosure restrictions (including
cross-period differencing), retention, and session revalidation remain release
gates. Do not mount the exact report directly in the administrator UI or CSV.

Three PostgreSQL regression scenarios authored; not executed/typechecked.
No production data or financial operations have been accessed.


## Canonical ledger posting evidence (third stage)

The internal `readAdvertisingLtvLedgerEvidence` reads existing
`ledger_entries` through the historical payer on `orders.client_id`, using
only explicitly attributed cohort members supplied by a trusted acquisition
reader. It does not derive acquisition from order dates, current role, or
`commission_campaigns` (which are pricing promotions, not advertising sources).
The query uses parameter-bound payer IDs and acquisition timestamps and an
exclusive UTC observation cutoff in the existing read-only report snapshot.
Input is capped at 10,000 cohort members and output at 10,000 postings;
excess evidence fails instead of producing truncated sums.

Only order-linked platform postings are examined. Fee and negative refund
postings with a consistent linked payment, non-cash order and an order created
after or at acquisition are isolated as *candidate posted amounts*. Known
mock provider labels are excluded; absent payment links, mismatched order
links, legacy cash, earlier orders and other posting kinds remain
unclassified. A provider label and a local ledger posting are not proof of
receipt, actual settlement, completeness, or valid revenue recognition.
No payer/ledger IDs or raw notes are returned by the diagnostic calculation.
No attempt is made to account for orderless postings or infer missing links.

`createPartialLtvLedgerFinanceReader` connects this evidence scan to the
existing finance slice contract, deliberately returning null net commission
and null paying customer count with partial coverage. It must not be used
as a final revenue source. Diagnostic totals are internal only; even an
empty scan cannot establish zero confirmed income. A trusted reconciliation
reader must verify bank/provider evidence, unlinked/grouped posting treatment,
adjustments, test exclusions, coverage and distinct paid customers before
publishing financial metrics. The historical cohort/consent reader and
retention policy are still required. No new ledger or financial mutation.

Three scenarios authored (two synthetic, one PostgreSQL); not executed or
typechecked. No live data, actual provider request, app/UI or activation.


## Restricted LTV projection (fourth stage)

The optional restricted reader uses a single explicitly server-configured
period and minimum distinct-subject threshold, copied at construction. It
does not take dates or thresholds from a caller. The exact internal report
and independently counted eligible customer evidence share the same
read-only repeatable-read PostgreSQL snapshot. Evidence must match the
scope and bucket; invalid/missing evidence never falls back to exact
aggregates. Permanent administrator eligibility is checked again after
the transaction against the current database state.

A bucket is omitted unless acquisition count is known and independently
verified. Both paying and nonpaying groups, and both contributing and
noncontributing groups for each known financial metric, must meet the
configured minimum. Unknown financial coverage remains null. Neither
suppressed IDs, counts of suppressed buckets, nor totals or evidence
counts are returned. This deliberately suppresses even some valid zero
amounts or fully paying cohorts. No production threshold is selected.

This is a defense-in-depth projection, not a proof of anonymization.
Dominance, repeated releases of the same or overlapping scopes, external
knowledge, changed underlying records and differences against other
reports can still reveal information. Before any presentation/CSV route:
approve a release schedule and cross-report disclosure policy, implement
a trusted distinct-subject evidence source and canonical attribution and
settlement readers, define retention and session revalidation, and run
the full PostgreSQL/CI checks. The fixed scope alone does not freeze
source records across repeated calls. The service remains unmounted.

Four scenarios authored (three pure, one PostgreSQL including revocation);
not run or typechecked. No live data, new financial authority or UI edits.


## Reviewed immutable release boundary (fifth stage)

The optional release registrar is unmounted and default-off. It accepts a
single deployment-owned, explicitly reviewed restricted aggregate artifact,
not an exact report or a live report callback. The artifact includes release
ID, approval and expiry instants, fixed scope, and restricted report coverage.
The parser rejects extra fields, invalid scope, inconsistent calculated values,
duplicate buckets and a minimum visible group/complement smaller than two.
The latter is only a structural floor, not the approved disclosure threshold;
no approval or provenance is inferred from this check. A trusted human review
must enforce the actual disclosure policy and verify source evidence before
supplying the artifact. There is no HTTP approval or configuration operation.

The validated artifact is serialized once; changes in source records or
mutations of caller objects cannot change what repeated reads return.
No output before approval or at/after expiry. No dynamic dates, thresholds,
exports, raw identities, or exact fallback. A separate rollout must coordinate
release versions, expiry, revocation and cross-release differencing across
all processes; this in-memory boundary does not implement a durable approval
registry or emergency revocation mechanism.

The GET capability and report routes use existing admin router RBAC, current
bearer authentication and permanent-admin database eligibility; the report
rechecks after reading and verifies expiry again. This reduces but cannot
eliminate the authorization race before HTTP transmission. No tokens or
source rows are returned. Existing HTTP no-store behavior applies once
mounted. No route registration in app.ts, UI, production configuration,
real reviewed release, or actual financial data exists in this stage.
Three regression scenarios authored (including PG-backed ACL with a
synthetic auth verifier); execution/typecheck and cumulative CI pending.


## Existing administrator money summary (sixth stage)

The application now registers the restricted release routes with an explicit
server dependency, advertisingLtvRelease. Production composition does not
supply this dependency; the capability is false without an enabled, reviewed
artifact. No new environment flag, financial write, report generation or
public route is introduced. Test composition can inject synthetic artifacts.

The existing money tab in AdminSummary contains a capability-gated card.
Only admin mode without an owner binding checks the capability. The operator
explicitly loads or refreshes the report. The DTO decoder rejects unexpected
fields, invalid scope/expiry, duplicate buckets, inconsistent coverage and
unexpected monetary formats. The frontend displays server-calculated values
without summing or recalculating them. Ruble formatting uses decimal strings
rather than floating point, preserving sub-kopeck averages. Unknown coverage
is explicit; zero is distinct from unknown. Campaign IDs are shown where no
approved display-name registry is available. No totals, raw details, CSV,
date picker or new navigation/styles are introduced.

The component drops data on auth-session events, tab visibility changes,
expiry and failed reload, and discards stale asynchronous responses.
Local expiry enforcement is a defense-in-depth check using the device clock.
This is not continuous same-tab server authorization or emergency revocation;
an already displayed report cannot be recalled remotely by this feature.
The component depends on successful loading of the existing admin summary.
Real data, an approved release, verified attribution/settlement evidence,
cross-release review and coordinated revocation remain missing. Browser
and Android acceptance, PostgreSQL and cumulative CI remain gates.
Three scenarios authored (two HTTP/PG and one pure decoder/formatting);
not executed or typechecked. Reconcile app.ts, helpers.ts and adminSummary.tsx
with the parallel cumulative owner/regional branches before integration.
