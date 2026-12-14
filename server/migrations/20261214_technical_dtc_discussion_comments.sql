-- DTC discussions are scoped by the server's canonical resolved discussion key.
create table if not exists technical_dtc_discussion_comments (
  id bigserial primary key,
  thread_key text not null check (thread_key ~ '^[0-9a-f]{64}$'),
  author_id uuid not null references users(id) on delete cascade,
  client_request_id uuid not null,
  body text not null check (char_length(body) between 20 and 800),
  body_sha text not null check (body_sha ~ '^[0-9a-f]{64}$'),
  state text not null default 'pending' check (state in ('pending','approved','rejected','hidden')),
  created_at timestamptz not null default now(),
  reviewed_by uuid references users(id) on delete set null,
  reviewed_at timestamptz,
  unique (author_id,client_request_id),
  unique (author_id,thread_key,body_sha)
);
create index if not exists technical_dtc_discussion_author_rate
  on technical_dtc_discussion_comments(author_id,created_at desc);
create index if not exists technical_dtc_discussion_by_thread
  on technical_dtc_discussion_comments(thread_key,id desc) where state='approved';

alter table technical_dtc_discussion_comments add column if not exists review_reason text;
create table if not exists technical_dtc_discussion_receipts (
  author_id uuid not null references users(id) on delete cascade,
  client_request_id uuid not null,
  comment_id bigint not null references technical_dtc_discussion_comments(id) on delete cascade,
  primary key (author_id,client_request_id)
);
