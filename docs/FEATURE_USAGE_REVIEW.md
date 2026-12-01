# P11-20 — advisory feature usage review (#354 / #324)

Status: isolated pure domain candidate. No automatic telemetry, persistence, route, UI or release. No changes to #334 guest intent / weekly analytics.

## Trusted input and methodology

* One row per stable, allowlisted feature and role, including **ordinary**, **critical** or **unknown** criticality from a server-owned feature registry.
* Two completed, disjoint, equally long UTC date ranges (start inclusive, end exclusive, max 366 days). Source attests comparable season/cohort, actual availability semantics and instrumentation version. Equal duration is not enough to establish seasonality.
* Denominator: distinct sessions for that role in which the feature was genuinely available and an eligible opportunity existed. Numerator: distinct eligible sessions with a verified use. Repeated clicks do not increase the count. Unknown role/permission, rollout, outage, instrumentation gap and unobserved feature availability must not produce a complete window. The existing guest intent observations cannot establish this denominator.
* A trusted adapter must verify registry identity, closed period, event semantics, historical role/feature access, comparable season, coverage and deduplication before calling the domain. Do not pass client-supplied counts or IDs.
* Explicit policy: minimum denominator >= 5 and low-use threshold in integer basis points. Values used in tests (100, 2%) are illustrative, not approved production defaults. Exact rational comparison avoids threshold rounding; displayed rates truncate to basis points.
* Protected/unknown-criticality features never become review candidates; unknown/partial coverage, incomparable windows and insufficient samples suppress both rates. If only current use is low, flag a recent/seasonal change for investigation, not persistent low usage. Both windows low yields an advisory UX review candidate. This does not establish a causal explanation, statistical significance or business value.

## Remaining integration gates

Reuse #324's canonical analytics intake and disclosure policies, not a second telemetry store. Establish consent, retention, authenticated role/availability instrumentation, historical permission semantics and server-side cohort/season policy. Limit report to an authorized analytics audience; use fixed cohorts/periods, suppression including numerator/complement where needed, protection against differencing and repeated queries, and audit. The pure result is **not** a safe disclosure API: exact internal rates could still reveal small counts, even when the denominator meets a minimum. No account IDs, raw events, exports, automatic collection or data transfers here.

Mount only after approval in the existing analytics cabinet. Keep SOS, rare emergencies and mandatory functions protected; do not remove, hide, relocate or change agreed UI automatically. No tariff, ACL, navigation, deployment or business rule change. Tests are authored, not executed; verify TypeScript and CI on the integrated exact SHA before merging.
