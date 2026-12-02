# P12-16 — candidate exact invoice review grant store

No matching existing document-specific grant table was identified on main. This is a proposed narrow store for the existing invoice-review permission, not a financial ledger or generalized role registry. No active migration or HTTP writer.

- Q now binds the grant to the exact historical invoice snapshot digest, including payer, order, invoice, buyer INN, historic payer and stored snapshot identity. Missing document and ungranted document are denied; snapshot validation occurs after grant. Digest is sensitive, not anonymized.
- PostgreSQL reader requires explicit active grant for actor/session/payment/order/payer/snapshot and unexpired database-clock deadline; shared lock and exact returned identity. No role-only fallback.
- Internal candidate writer requires independent canonical approval (including exact command digest, single-use consumption, actor authority, target locks and audit in same transaction). The proposed CAS advances epoch on every issue/revoke. Initial insert cannot overwrite; revoke retains tombstone. No automatic replay on ambiguous acknowledgement; reconcile actual state. The 15-minute issuance limit is provisional. No authority to pay or edit financial documents.
- Candidate SQL guard protects monotonic generation and ordinary deletion, not privileged DDL or backup rollback. Scope ID is the historical payer account, not verified legal identity. No grant created from admin role alone. No actual approval provider, no automatic issuance, no route mounting.

Production blockers: choose canonical permission lifecycle with owner, independent approval issuance/consumption/audit, lock-order and DB privileges, retention and deletion policy (tombstones/session hashes), backup/restore, real PG concurrency and integration tests. Tests authored, not run or typechecked. No live state or server changes.
