# P11-20 — fixed feature usage review report

Status: staged and unmounted. Builds on FEATURE_USAGE_REVIEW.md. Existing #334 observation report measures guest intent, not authenticated opportunities to use features; it is not substituted as a denominator.

## Contract

The server chooses one immutable release, with a registry and methodology revision, role/feature scope, two completed disjoint equal-length UTC windows and explicit policy. Source rows must match every supplied scope and date; unknown/missing rows are never interpreted as zero. Trusted source must establish historical role and availability, deduplicated eligible/used sessions, comparability and complete coverage, and bind all data to the immutable release. The service validates these declared facts but cannot independently establish them from guest observations.

Only coarse recommendations are returned. Both periods must satisfy the domain's minimum denominator and additionally have at least the configured minimum number of used and unused eligible sessions. Zero and small numerator/complement groups, protected/unknown criticality, incomplete or incomparable data are omitted. No exact rates, counts, hidden IDs, hidden count, arbitrary filters, export or history. Empty visible results do not mean zero usage. Thresholds in tests are examples, not production policy.

The provider must independently approve the exact canonical report digest against the immutable underlying snapshot and cross-report disclosure policy, including repeated/overlapping cohorts, role partitions, other reports, revisions and external knowledge. A digest alone does not establish privacy. Do not auto-authorize a new digest on first access; approval and release immutability must be durably enforced. Even coarse output and omission patterns can reveal information. No claim of anonymization.

## Mount and acceptance gates

Optional GET /api/admin/analytics/feature-review accepts no query parameters. Explicit host dependency only; no app registration. Require current authenticated admin plus explicit analytics grant; mandatory durable shared actor/global request budget before reading; live authorization before budget, after read and after disclosure decision. Provider failures must fail closed under the existing HTTP error policy. No data persisted here. Production provider must enforce final session/revocation race semantics and a consistent snapshot; the callbacks in this stage are contracts, not actual implementations.

Next: implement canonical #324 authenticated feature opportunity instrumentation only after consent/retention/registry review, verified immutable publication and disclosure approval storage, actual authorization/budget providers, then conditional existing admin analytics panel. No second telemetry store, no changes to approved UI or active analytics CI. Seven synthetic scenarios authored, not run; verify typecheck, route integration, privacy and cross-report disclosure, concurrency, web/Android and exact-SHA CI before enabling.
