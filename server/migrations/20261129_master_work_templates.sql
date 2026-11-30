-- Personal reusable draft work descriptions, not orders, tariffs or accounting entries.
create table master_work_template_revisions (
  owner_id uuid not null references users(id) on delete cascade,
  template_id uuid not null,
  revision integer not null check (revision > 0),
  title text not null check (char_length(title) between 2 and 80),
  unit text not null check (char_length(unit) between 1 and 24),
  quantity_milli integer not null check (quantity_milli between 1 and 1000000),
  reference_unit_price_kopecks integer check (reference_unit_price_kopecks between 0 and 100000000),
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (owner_id, template_id, revision)
);
comment on table master_work_template_revisions is
  'Private versioned draft templates. No evidence of completed work, approved price or payment.';
