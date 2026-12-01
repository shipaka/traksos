-- P11-13 candidate only; intentionally outside active migrations.
-- One append-only personal preference stream per account and shop category.
-- No organization ownership or purchasing authority follows from these rows.
create table shop_brand_preference_revisions (
  user_id uuid not null references users(id) on delete cascade,
  category text not null check (char_length(category) between 1 and 30),
  revision integer not null check (revision > 0),
  request_id uuid not null,
  brands text[] not null check (cardinality(brands) <= 12 and array_position(brands,null) is null),
  created_at timestamptz not null default now(),
  primary key(user_id,category,revision),
  unique(user_id,request_id)
);
-- Runtime service serializes edits on the existing users row and never updates
-- revision rows. Restrict UPDATE/DELETE in production role grants when approved.
-- Account erasure policy intentionally cascades only these personal preferences.
