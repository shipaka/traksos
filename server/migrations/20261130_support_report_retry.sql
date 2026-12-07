-- Stable owner-scoped retry key for the optional standalone technical report.
alter table support_tickets add column technical_report_key uuid;
create unique index support_technical_report_retry
  on support_tickets(user_id,technical_report_key)
  where technical_report_key is not null;
alter table support_tickets add constraint support_technical_report_standalone
  check (technical_report_key is null or
    (order_id is null and ledger_entry_id is null and topic='Не работает приложение'));
