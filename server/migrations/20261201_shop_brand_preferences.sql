-- P11-13 personal manufacturer preferences. Additive only.
-- No shop opening, permissions, payment changes or corporate data.
create table shop_brand_preference_revisions (
  user_id uuid not null references users(id) on delete cascade,
  category text not null check (char_length(category) between 1 and 30),
  revision integer not null check (revision>0),
  request_id uuid not null,
  brands text[] not null check (cardinality(brands)<=12 and array_position(brands,null) is null),
  created_at timestamptz not null default now(),
  primary key(user_id,category,revision),
  unique(user_id,request_id)
);
create index shop_brand_preference_export_idx
  on shop_brand_preference_revisions(user_id,created_at desc,category,revision desc);
-- Runtime serializes revisions with the account row lock. Soft account
-- erasure deletes these personal rows in the existing privacy transaction.
-- Do not apply the historical docs/sql candidate separately.
