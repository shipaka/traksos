# P12-02 T6 — current driver invitation view

Candidate internal read service for an existing order, not an HTTP endpoint. It uses the
same per-order advisory transaction lock and complete history projector as T2/T3. It
requires the actual current owner or directly assigned active driver, canonical T5 scope
epoch, T4 arrival eligibility and live session. It never uses a fabricated write command
as read permission. Authorization is checked on both sides of the bounded history query.

The owner may discover their currently assigned driver's ID to prepare a proposal only
when the current slot is empty. The driver receives only their own current invitation:
pending, accepted or expired. Expired slots must be explicitly revoked before replacement,
consistent with T2. Revoked or old-epoch slots do not reappear. A foreign current driver
slot, malformed history or excess records blocks the view rather than guessing.

The minimal view contains no phone number, owner/vehicle ID, other contact details,
historical IDs, payment data or delivery confirmation. Its control flags are advisory:
T2 must revalidate all authority, scope, revision, request ID and time on each command.

## Remaining release gates

Default off and unmounted. T5 verified deployment/restore fencing and real SQL migration,
shared lock ordering, account and organization permission review, bounded history retention,
and transaction/load/expiry race tests are required. No historical withdrawal or receipt
lookup after loss of scope is supplied here. No mechanic/payer access, masked telephony,
HTTP admission, final response authorization, web/Android screen or provider integration.
The seven service tests and adapter tests are synthetic and require execution/typechecking.
