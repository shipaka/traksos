-- Permanent employment assignment pilot, separate from temporary moderator
-- capability grants. No global user role, financial ledger or automatic backfill.
create table platform_staff_cabinet_assignments (
  id uuid primary key default gen_random_uuid(),
  subject_id uuid not null references users(id),
  issuer_id uuid not null references users(id),
  staff_role text not null check (staff_role in ('accountant','analyst','advertiser')),
  invited_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null,
  accepted_at timestamptz,
  ended_at timestamptz,
  ended_by uuid references users(id),
  check (subject_id<>issuer_id and expires_at>invited_at),
  check (accepted_at is null or (accepted_at>=invited_at and accepted_at<expires_at)),
  check ((ended_at is null and ended_by is null) or
    (ended_at is not null and ended_by is not null and ended_at>=invited_at))
);
create unique index platform_staff_cabinet_current_subject
  on platform_staff_cabinet_assignments(subject_id) where ended_at is null;
create index platform_staff_cabinet_issuer on platform_staff_cabinet_assignments(issuer_id,id);
