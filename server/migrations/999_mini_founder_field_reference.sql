-- One-use, short-lived, read-only founder reference challenge. Separate from activation.
create table if not exists mini_founder_field_challenges (
 challenge_id uuid primary key,
 license_id uuid not null references mini_founder_bindings(license_id) on delete cascade,
 nonce text not null check(nonce ~ '^[0-9a-f]{64}$'),
 expires_at timestamptz not null
);
create index if not exists mini_founder_field_challenges_license_expiry
 on mini_founder_field_challenges(license_id,expires_at);
