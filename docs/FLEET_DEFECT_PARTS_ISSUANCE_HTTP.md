# P12-04 S — optional intent HTTP workflow

The existing parts registrar adds POST /intent only when both issuer and its
distinct disclosure fence are provided. N composition requires explicit
issuance dependencies, separate execute/disclose admission and the same O/Q
authority for issue and C evidence validation. The default remains disabled.

J calls the actual issuer in the canonical locked callback under K/L/M
append authorization. It re-resolves the exact unused intent and rechecks
the source/permission version before returning. After commit, a second
canonical transaction verifies the exact command, intent, session and version
fingerprint, re-resolves live approval and checks authority again. F also
reauthenticates before and after the disclosure callback. The response is
only intentId/requestId. No proof, internal fence or session data is exposed.

R client issuePrepared sends expectedRevision plus the original immutable
request. The caller retains that prepared object on uncertain response and
may explicitly retry while its generation is live. It is not a durable
recovery mechanism across invalidation/restart. No automatic retry or
stock/procurement mutation. Issuance is not confirmation.

No app mount, real compatibility authority, durable admission, live legal
ACL or active migrations yet. O approval provider must independently verify
current sheet selection, predecessor, catalog and reviewer; route inputs
are not proof. Six mock scenarios authored, not run/typechecked; real
J/O/PG end-to-end issuance and concurrency, privilege/timeout checks,
and UI workflow integration remain required before enablement.
