# P12-04 O — one-use review intent candidate

Concrete internal issuer and C-compatible evidence resolver. No public issuance
route. Trusted authority must independently check real compatibility records,
mechanic confirmation or explicit withdrawal and return a durable version.
The caller supplies only selection, prior event, request ID and requested action.
Server generates the intent ID and five-minute expiry (provisional).

The immutable intent binds the exact session hash, actor, membership, vehicle
scope, organization, revision, request ID, previous event and selection.
Resolution compares stored approval with a newly verified approval and checks
proof, permission and wall-clock expiry again. No failure implies withdrawal.
C exact replay still returns the prior receipt without resolving a used intent.

Inactive DDL adds a single-consumption uniqueness constraint and composite
scope FK to the evidence table. It must be reviewed together with C and
canonical #345 migrations, privilege and retention policy; do not apply to
existing records without explicit reconciliation. Runtime must not mutate
approvals or delete used intents. The issuer and C append must execute under
the same canonical lock protocol; expiry at the final write, concurrent
consumption/rollback, quota, schema and actual PostgreSQL tests remain gates.
A fresh DB insert failure must not trigger an automatic new request ID.
No stock allocation, purchasing, payment or roadworthiness decision.

Actual catalog/mechanic evidence authority, live operation grant, issuance UI,
durable rate limit, retention and deployment remain outstanding.
Seven mock scenarios authored, not run/typechecked.
