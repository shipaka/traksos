-- Optional consented diagnostic evidence belongs to the existing support ticket.
alter table support_tickets
  add column diagnostic_context jsonb,
  add column diagnostic_attached_at timestamptz,
  add constraint support_diagnostic_context_pair check (
    (diagnostic_context is null and diagnostic_attached_at is null) or
    (diagnostic_context is not null and diagnostic_attached_at is not null
      and jsonb_typeof(diagnostic_context)='object'
      and (diagnostic_context->>'provenance') is not distinct from 'user_reported')
  );
