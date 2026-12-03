-- REVIEW CANDIDATE ONLY. No active migration.
-- At most 5 * (1 + 1024 + 1024) = 10245 rows, independent of request count.
-- No raw IP, credential hash, account ID, report ID or per-request record.
create table mini_annotation_admission (
  action text not null check(action in ('append','history','upload','read','revoke')),
  dimension text not null check(dimension in ('global','network','credential')),
  slot integer not null check((dimension='global' and slot=0)
    or (dimension in ('network','credential') and slot between 0 and 1023)),
  bucket bigint not null check(bucket>=0),
  used integer not null check(used between 1 and 300),
  primary key(action,dimension,slot),
  check(used <= case action
    when 'append' then case dimension when 'global' then 180 when 'network' then 30 else 12 end
    when 'history' then case dimension when 'global' then 300 when 'network' then 40 else 20 end
    when 'upload' then case dimension when 'global' then 60 when 'network' then 10 else 5 end
    when 'read' then case dimension when 'global' then 180 when 'network' then 30 else 15 end
    when 'revoke' then case dimension when 'global' then 120 when 'network' then 20 else 8 end
    else 0 end)
);
revoke all on mini_annotation_admission from public;
-- Require a separate nonzero 32-byte HMAC secret, consistent across replicas.
-- Runtime role: SELECT/INSERT/UPDATE only; no client or public access.
-- Review quota changes, clock regression, key rotation, proxy normalization,
-- contention and retention before migration. Never use as authorization.
