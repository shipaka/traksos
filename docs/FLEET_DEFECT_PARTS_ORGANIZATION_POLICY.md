# P12-04 M — bind existing organization read grant

Source: P9-04 ACL integration branch, fleetDefectReadGrants.ts blob ea362c2c,
fleetOrganizationVehicleScope.ts and fleetOrganizationInvitations.ts.
The SQL adapter matches their existing staged organization/member/vehicle
and explicit defect read grant schema; no new ACL or migration.

Compose K(L(M(independentPolicy))) with J and the actual
FleetDefectLiveReadAuthorizer. Its existing locked transaction and verified
legal vehicle binding remain mandatory. M checks exact active mechanic
membership, current vehicle scope, explicit unrevoked defect grant, current
owner and account roles and deletion/preview status. The grant identity,
owner membership identity and actor role enter the version so observed
re-grants cannot reuse an old version. No fallback to legacy owner rights.

An independent operation policy remains mandatory for all three operations.
No owner/mechanic rights are automatically granted, and the owner is not
silently treated as a mechanic. This module does not grant historical
access, confirm compatibility or allocate stock. No app or route mounting.

Integration prerequisites: reconcile P9-04 ACL and P12-04 branches, legal
vehicle binding, exact operation permissions and canonical catalog/demand
versions, real database locks and monotonic invalidation, bounded transaction
cost, and PostgreSQL/browser/Android CI. SQL reads do not independently
prove lock ownership or rule out ABA. Seven mock scenarios authored, not run.
