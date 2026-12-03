-- REVIEW CANDIDATE. Not an active migration.
begin;
create table tech_document_search_admission (
  slot integer primary key check(slot between 0 and 1024),
  bucket bigint not null check(bucket>=0),
  used integer not null check(used between 1 and 120)
);
revoke all on tech_document_search_admission from public;
-- Runtime SELECT/INSERT/UPDATE only; no owner or inherited owner role.
-- At most 1025 rows; no raw user/session/network identifiers or search terms.
commit;
