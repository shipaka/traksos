# P12-20 — receipt primary identity pin (Y)

The role-pinned S–X receipt composition now requires explicit common
primary identity for the three database lanes: systemIdentifier (signed
64-bit decimal PostgreSQL system identifier), databaseOid (unsigned
32-bit nonzero decimal) and postmasterStartedUs (positive decimal epoch
microseconds). Values are copied at construction. Do not derive them from
the worker's initial connection or rotate them automatically on mismatch.

The candidate protected boolean function matches_ltv_receipt_primary checks
the actual system identifier, database OID and exact postmaster startup time
on a non-recovery server. The expected values are provided as parameters
and the actual identity is not returned. Each lane's restricted transaction
facade calls it after the catalog/role check and again before commit. The
five protected functions now include this common identity assertion; all
three lanes require its EXECUTE, the ordinary application is denied.
A missing function, missing privilege, mismatch or ambiguous response
blocks that transaction. A reader mismatch is mapped by the earlier
receipt service to not_confirmed, never a recorded receipt.

No grants or policy configuration are applied. The function owner requires
explicitly reviewed permission to call pg_control_system(); do not grant
that raw control-data function to worker roles. Review the function ACL,
exact body and owner alongside the other candidate catalog checks.
Before enabling, an independent operator must establish the expected
identity from authenticated infrastructure and verify that each pool routes
to the same approved primary. Restart, database replacement or primary
change requires an explicit reviewed reconfiguration and fresh acceptance;
never bypass the mismatch by learning identity from an untrusted pool.

System identifier is shared by physical replicas, and database OIDs and
postmaster timestamps are not cryptographically unique instance identifiers.
These checks are a conservative misrouting/restart guard, not a proof of
TLS, physical isolation, absence of split brain, or failover atomicity.
A prior transaction may already have consumed rate budget when a later
reader or guard rejects. No refund or replay is triggered. PostgreSQL
version compatibility, control-function permissions, exact timestamp
precision, primary routing, actual privileges, concurrent DDL and
multi-session restart/failover behavior require real acceptance tests.

Five additional mock scenarios authored, not run or typechecked.
No active migration, grants, production configuration, main, VPS, PR
or CI changes. Integrate the cumulative sibling delta after R with the
separate ingress/catalog/storage work; do not merge wholesale.
