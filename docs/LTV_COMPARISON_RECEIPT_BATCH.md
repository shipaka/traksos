# P12-20 — batch reconciliation of historical receipts (T)

Extends sibling receipt S, not the parallel protected ingress/role preflight.
An operator may reconcile a bounded list of already prepared uncertain
selection/stop intents. This is not a new queue, ledger, scheduler or replay.

The caller supplies an explicit limit from 1 to 25 (proposed hard ceiling,
not production sizing), one scope, exact reference, previous generation and
bundle or null for stop. Immutable copies preserve order. Duplicate
references, generations and selected bundles, cross-scope or invalid input
block before reads. Independent batch and per-intent historical permissions
are checked before the first read and again before returning; the existing
receipt reader also checks item authority around each read. A batch or item
revocation detected by the final fence discards all results.

Results are positional and minimal: recorded with exact successor generation
or not_confirmed. A missing row is not evidence of failure. No writes, retries
of mutation commands, automatic releases, financial amounts or claims about
current publication. Each item reads separately, so a batch is not an atomic
snapshot. A lost response must never be treated as permission to replay.
No externally reachable endpoint or real authorization provider is added.

Eight synthetic TypeScript cases and seven SQL assertion groups are authored,
not run. SQL fixture uses a disposable database and rollback after J/Q/R/S,
not durable commit evidence. Separate-role, real primary/failover, concurrent
commit/rollback, final authority race/ABA and restore tests remain required.
A real bounded admission budget, time limits for external authorization,
dedicated historical-reader role and scope/epoch policy are mandatory before
any operator mount. The Q/R/S/T role catalog preflight in the other branch
must be expanded for the receipt function and independent historical role.
Integrate the eight-file sibling delta after R, reconcile with protected
ingress and role preflight; do not merge the sibling wholesale.
