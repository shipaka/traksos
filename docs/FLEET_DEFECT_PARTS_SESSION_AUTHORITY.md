# P12-04 K — existing session authority

Candidate adapter for J, on the same isolated source branch. No route registration,
migration, new permission registry, stock reservation or procurement.

The existing sessions.token_hash and users rows are read within J's canonical
transaction. The raw bearer is SHA-256 hashed and only the digest is sent to the
independent policy. Active account, exact actor, actual expiry and admin-preview
expiry are required; current database wall clock is used. A second read rejects
observed revocation or changed session expiry. The fence version incorporates the
session and independent operation policy version. No positive default, no
permission inferred from a technical vehicle read or session alone.

The independent policy still must implement the actual canonical membership,
role/allowlist rules, exact revision and evidence versions (including monotonic
invalidators), current rights to preview, append and historical receipts, and
existing demand/intent adapters. This module does not replace AuthService or
claim that two SQL reads eliminate races: the outer canonical lock order,
session revocation linearization, DB isolation, expiry/ABA, commit/disclosure
race and real PostgreSQL tests require review before any mounting. No use of
the mini driver is claimed. Five mock scenarios authored; not executed.
