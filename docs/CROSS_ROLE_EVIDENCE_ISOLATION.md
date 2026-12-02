# P12-19 — Evidence isolation, stage S2

Related: #355, #345, #107, #335; coordination #278.
Extends S1 in the same isolated candidate.

Six new synthetic PostgreSQL/HTTP cases in
`server/test/crossRoleEvidenceIsolation.test.ts`:

1. Raw repair photo bytes, exact order/photo binding, including a caller
   authorized for the substituted order and an unknown photo ID.
2. Nonempty payment fixture, payer and admin positive controls, denial
   for unrelated users and assigned performer, no checkout URL leakage.
3. Staff document read with exactly one new staff audit entry; unrelated
   master denied, without fabricating a staff read.
4. Account export with an injected foreign user ID: export remains scoped
   to authenticated account; unrelated private marker absent.
5. Former performer after committed synthetic assignment replacement:
   order and photo denial, current assignee positive control.
6. Actual admin role-change endpoint revokes both old session tokens.

Fixtures use direct SQL only to establish order assignments and inert payment
evidence in the disposable database. They do not prove the real dispatch,
reassignment or bank workflow. No external checkout call. No changes to
production business logic or privileges.

## Static review finding — export policy

At main 7d4afffb, PrivacyService.export selects order description, address
and financial amounts using client_id OR created_by OR performer_id.
OrdersService.list/mustSee instead check a current driver/vehicle relationship
for the historical creator. Therefore a former driver may retain a broader
personal export than ordinary order reads. Service bookings and other
historically scoped exports also need review. This is a source-level finding,
not a reproduced incident. See server/src/services/privacy.ts and
server/src/services/orders.ts.

Do not simply remove all historical personal data from a subject-access
export: retention, access to the user's own actions, and redaction of
third-party data need an explicit policy and canonical organization/role
history. Recommended separate coordinated step: identify historical
self-authored data, distinguish third-party company addresses and sums,
redact fields without live authority, preserve legally required records
and define a separate reviewed export process if required. Add exact
former-driver export regressions once that boundary is agreed. No data
has been changed and no legal conclusion is asserted.

## Deferred

Use only the existing disposable test database and test harness (drops public
schema). Tests not executed/typechecked. No CI initiated manually.
S1 and S2 total twelve authored scenarios. Remaining: real organization
transfer and historical export policy, document deletion, dispatch lifecycle,
web/Android cache and deep links, recurring coordinated CI, investigation of
any failures. No main/PR/VPS or active configuration changes.
