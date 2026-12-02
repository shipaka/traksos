-- REVIEW CANDIDATE ONLY. Not an active migration.
-- Retention, privacy, least privilege and independently approved writer required.
create table counterparty_invoice_review_grants (
 actor_id uuid not null, session_hash text not null check(session_hash ~ '^[a-f0-9]{64}$'),
 payment_id uuid not null, order_id uuid not null, scope_id uuid not null,
 snapshot_sha256 text not null check(snapshot_sha256 ~ '^[a-f0-9]{64}$'),
 active boolean not null, expires_at timestamptz,
 approval_id uuid not null, epoch bigint not null check(epoch>0),
 changed_at timestamptz not null default clock_timestamp(),
 primary key(actor_id,session_hash,payment_id),
 check((active and expires_at is not null) or (not active and expires_at is null))
);
-- No cascading deletion: removing a tombstone could reset epoch and allow ABA.
-- Historical approval consumption and audit are the responsibility of the canonical
-- approval provider in the same transaction, not duplicated in this table.
create function counterparty_invoice_grant_guard() returns trigger language plpgsql as $$
begin
 if tg_op='DELETE' then raise exception 'grant tombstone cannot be deleted'; end if;
 if tg_op='INSERT' then
   if new.epoch<>1 or not new.active then raise exception 'invalid initial grant'; end if;
   return new;
 end if;
 if new.actor_id<>old.actor_id or new.session_hash<>old.session_hash or new.payment_id<>old.payment_id
    or new.epoch<>old.epoch+1 or new.approval_id=old.approval_id then
   raise exception 'grant identity or generation violation';
 end if;
 return new;
end $$;
create trigger counterparty_invoice_grant_guard_trigger
 before insert or update or delete on counterparty_invoice_review_grants
 for each row execute function counterparty_invoice_grant_guard();
-- Restrict table writes/TRUNCATE/DDL and backup restore; triggers do not protect superusers.
