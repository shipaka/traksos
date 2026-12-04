-- #340: conservative version binding. Existing or manually imported confirmations
-- with no version are stale, not grandfathered. No raw evidence stored here.
alter table performer_quality_revisions add column evidence_version text;
alter table performer_quality_revisions add constraint performer_quality_evidence_version_format
  check (evidence_version is null or (state='confirmed' and evidence_version ~ '^[0-9a-f]{64}$'));
