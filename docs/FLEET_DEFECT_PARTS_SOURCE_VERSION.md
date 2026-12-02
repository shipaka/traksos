# P12-04 L — source version fence

Compose `new FleetDefectPartsSessionAuthority(new FleetDefectPartsSourceVersion(policy))`
with J's existing provider. Policy is still mandatory and independent; no route
mount, schema migration or new permission registry. No external provider call
should have irreversible effects in the retryable canonical transaction.

Preview and append require the exact current confirmed P9-04 revision and
matching owner/vehicle/sheet; historical receipts require only exact revision
existence and actor-only evidence metadata. Existing append-only candidate table
is read twice; the digest covers ordered event IDs and exact bigint sequences,
not payloads. Scope and revision changes or ambiguous data deny disclosure.
External permission is checked before any source read and again between reads.

Provisional limits: 2,000 evidence rows per scoped revision and 256 KiB serialized
snapshot. Overflow fails closed. The source stamp is not proof of database
immutability or globally monotonic source state: privileges preventing update/
delete, canonical lock order, durable session/ACL and catalog/demand invalidators,
read isolation and anti-ABA rules remain prerequisites. Query/index cost and
large revision handling need real PostgreSQL review. Source metadata and digest
are internal only. No policy thresholds or production activation approved.
Seven mock scenarios authored, not run.
