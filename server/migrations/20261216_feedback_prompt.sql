-- Only aggregate visit state. No search terms, route names or device IDs.
create table feedback_prompt_state (
  user_id uuid primary key references users(id) on delete cascade,
  last_visit timestamptz not null,
  active_days smallint not null check (active_days between 0 and 3),
  next_prompt timestamptz not null
);

alter table support_tickets add column suggestion_key uuid;
create unique index support_suggestion_retry on support_tickets(user_id, suggestion_key)
  where suggestion_key is not null;
