-- Founder grants are independent from paid subscriptions and platform accounts.
-- No phone, plaintext invite, reusable bearer token or private key stored here.
create table if not exists mini_founder_bindings (
 slot integer primary key check(slot between 1 and 3),
 license_id uuid not null unique,
 phone_digest text not null unique,
 device_fingerprint text not null unique,
 activated_at timestamptz not null default now(),
 revoked_at timestamptz
);
create table if not exists mini_founder_challenges (
 slot integer primary key check(slot between 1 and 3),
 challenge_id uuid not null unique,
 license_id uuid not null,
 nonce text not null,
 phone_digest text not null,
 expires_at timestamptz not null
);
