# P12-15 — candidate Mini Diagnostic annotation gate

Status: CODED candidate, unmounted, tests authored only. Coordination #355, #87, #116, #351; base Mini foundation PR #323, 7c72bf2b34488bc0698459e73476c2c790dd1884.

## Existing sources
- Android MiniPrivateHistory queues OFFLINE_IMPORT summaries to /api/mini/private-reports.
- miniSubscriptions.ts validates the payload and persists mini_private_reports using owner_id + id. Only validated associations are stored in the dedicated columns; never authorize using the client payload association.
- miniTimeline.ts deliberately exposes short allowlisted metadata; do not extend it with private annotation content.
- Main lacks this Mini foundation; do not cherry-pick this as a stand-alone production integration.

## Gate
The request contains only operation ID, report ID, optional comment, up to five protected photo references and observed time. The server must supply a current exact actor, report owner and ID, verified organization and single canonical association (truck, trailer or order), monotonic authority epoch, canonical immutable report digest, complete annotation history, current server time and verified protected-photo evidence. No implicit access from a subscription, old membership, report UUID, client-supplied scope or shared summary. Unassociated reports fail closed in this candidate. No original report update, DTC edits, file bytes, public URLs, or photo sharing. Exact retry returns only operation ID, not content. Same operation with another actor, epoch or payload is a conflict. The bounds (2000 characters, 5 photos, 500 historical entries) are provisional; do not silently truncate or delete history to pass the gate.

## Integration gates (not implemented)
1. Resolve exact canonical owner+report ID and actual organization/vehicle/order authority, with revocation and epoch semantics for ownership/assignment changes. Account and organization are distinct. Determine stable digest of immutable report JSON from the existing record. No guessed scope or synthetic grant.
2. Agree on a single append-only annotation persistence model linked to the existing report; unique (report owner, report ID, operation ID), exact append/ack atomicity, current authority and complete history under shared lock. Keep original report immutable. Define authorized deletion/retention with existing report deletion and sharing rules.
3. Reuse protected file service after explicit permission, content verification/size limits, malware review, metadata stripping, and private storage. Revalidate photo ownership and exact report association at commit and read; revoke access on scope changes. Never trust client evidence or expose object URLs. No uploads implemented here.
4. Android durable account-scoped outbox must retain pending annotations until exact ACK, never transfer pending entries to another account, and handle expired/revoked access without claiming success. No Android changes yet. Read routes need independent current authorization, bounded pagination and redaction; shared timeline stays minimal.
5. Real DB concurrency, authorization, privacy, upload, offline, Web/Android regression and CI on exact integrated SHA. No main merge or deployment until approved checks. This is not evidence of physical diagnostic capability or an integration with TechBase DTC publication.
