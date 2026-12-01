-- Candidate only. Apply after BOTH stoEntranceCorrections.sql and the existing
-- 20261127_sto_directory*.sql migrations from stage/sto-map-cluster-directory-20261127.
-- No catalog duplication; exactly one canonical target for every correction.
alter table sto_entrance_corrections alter column center_id drop not null;
alter table sto_entrance_corrections add column directory_id text
  references sto_directory_sites(id) on delete restrict;
alter table sto_entrance_corrections add constraint sto_entrance_exactly_one_target
  check ((center_id is not null) <> (directory_id is not null));
create unique index sto_entrance_one_pending_per_reporter_directory
  on sto_entrance_corrections(directory_id,reporter_id) where status='pending' and directory_id is not null;
create index sto_entrance_directory_history on sto_entrance_corrections(directory_id,created_at desc,id);
