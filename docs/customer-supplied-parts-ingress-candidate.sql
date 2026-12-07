-- REVIEW CANDIDATE. Not an active migration.
begin;
create table customer_parts_ingress_admission (
  lane text not null check(lane in ('capability','read','write','photo_upload','photo_read')),
  slot integer not null check(slot between 0 and 256),
  bucket bigint not null check(bucket>=0),
  used integer not null check(used between 1 and 600),
  primary key(lane,slot)
);
revoke all on customer_parts_ingress_admission from public;
-- Runtime SELECT/INSERT/UPDATE only; no owner or inherited owner role.
-- At most 1285 rows, no raw IP, order, account or session identifiers.
commit;
