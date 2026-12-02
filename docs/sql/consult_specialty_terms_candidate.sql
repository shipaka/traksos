-- CANDIDATE ONLY. Apply only after quote and pending candidates and privacy/privilege review.
alter table consult_specialty_quotes add column terms_revision text, add column terms_snapshot jsonb;
alter table consult_specialty_quotes add constraint consult_specialty_terms_pair check (
  (terms_revision is null and terms_snapshot is null) or
  (terms_revision is not null and terms_revision ~ '^consult-terms:[a-f0-9]{64}$'
    and terms_snapshot is not null and jsonb_typeof(terms_snapshot)='object')
);
-- A deployment must protect immutable terms from UPDATE by other writers,
-- enforce pending_terms_revision = terms_revision on new reservations and
-- provide an approved retention/deletion policy for customer descriptions.
-- No activation, migration or grants provided here.
