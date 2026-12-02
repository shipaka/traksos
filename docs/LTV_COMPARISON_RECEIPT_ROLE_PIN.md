# P12-20 — receipt database lane identity (X)

The role-pinned internal composition factory connects the actual S–W receipt
reader, durable admission adapter and cluster guard through three separately
provisioned PostgreSQL pools. Distinct pool objects and five distinct role
names (owner, ordinary app, reader, budget, guard) are mandatory. No actual
credentials, grants, production role names or connection URLs are supplied.

For every transaction the facade sets the lane's fixed transaction settings
before reading the catalog, including reader read-only mode and guard
read-committed isolation. It fixes the search path and checks database name,
session user, effective user, primary status, dangerous role attributes and
role membership. The schema must belong to the configured owner. The four
receipt functions must exist with exact signatures, expected owner,
SECURITY DEFINER and fixed search path. The ordinary app must not have
effective EXECUTE on those functions. The current lane must have exactly
its intended effective function execution privileges in the protected
schema, no execute grant option, no schema CREATE or usage grant option,
and no direct relation/column/sequence privileges in that schema.

The transaction facade allows only the exact existing lane-specific SQL
strings and parameter counts, with the fixed setup calls treated as
already applied. Generic query/exec/close outside the transaction is
blocked. Unexpected SQL invalidates the transaction even if a trusted
callback catches the error. The facade expires after callback completion.
The catalog checks repeat before commit; a lost match or callback retry
fails rather than returning an earlier result.

This is a defense-in-depth wrapper for trusted internal code, not a general
SQL sandbox, a grant installer, an externally reachable endpoint or an
atomic authorization fence. Do not expose the raw pools or callback facade
to untrusted callers. Distinct database object references and matching
database names alone cannot prove a common physical cluster. Verify pool
identity, system identity, TLS and primary routing separately. The catalog
checks do not establish exact function body, relation constraints, absence
of all indirect privilege paths or protection from concurrent DDL after
the final check. The parallel T–W catalog/storage checks and actual
independent authority remain necessary. A transaction error may conservatively
consume a prior admission charge; no financial operation is replayed.

Eight mock scenarios are authored, not run or typechecked. Real PG role
membership, privilege inheritance, catalog visibility and SQL syntax,
transaction settings, cross-process contention, failover, pool and deadline
behavior still require acceptance testing. Strict role separation and
protected-schema privilege assumptions must be confirmed against the real
deployment. No grants, active migration, main, VPS, PR or CI changes.
Integrate the cumulative sibling delta with the separate ingress/catalog
work after R; do not merge the sibling wholesale.
