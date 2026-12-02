# Realtime handshake authority fence (P12-19 / #115)

Status: candidate code, not verified or deployed. Base daef9aa1a2748a29a8b184f15b69fcc473599a09.

## Changes

- The existing gateway validates the ticket-bound session or legacy bearer again after the asynchronous initial auth / administrator preview lookup and before socket registration or hello.
- Compare a snapshot of the actual AuthService fields: user ID, status, owner_id and sorted roles. Mismatch, authentication failure, expired/invalid preview or closed transport denies admission. The periodic existing check uses the same snapshot.
- Ticket mode accepts exactly one ticket and no query bearer or Authorization header; invalid ticket attempts never fall through to legacy authentication. Legacy URL token compatibility is preserved when there is no ticket, per #115.
- No changes to the ticket store, HTTP ACL, Hub routing, business rules or production infrastructure.

## Tests

`server/test/realtimeHandshakeFence.test.ts`: actual loopback WebSocket gateway and Hub, mocked AuthService/DB only. Seven test cases: valid ticket, lost session/authentication error, identity/role/owner/status mismatch, expired preview, ambiguous credentials, valid and revoked legacy bearer, periodic owner change.
Run the targeted test in the server package with `node --import tsx --test test/realtimeHandshakeFence.test.ts` after installing project dependencies. No CI or test execution is claimed at this stage.

## Release gates and limits

- Each admitted upgrade now requires one additional authentication read. Check 200-client load and connection storms with the real PostgreSQL pool, including legacy clients.
- This is not atomic revocation: authorization can change after the final read; current periodic recheck interval, eventual close and hint delivery window remain. owner_id is only one scope field, not a complete organization or permission epoch. Preview timer reflects the observed deadline; newly shortened preview expiry is caught by periodic authentication, not necessarily instantly.
- Confirm installed native clients do not combine tickets with an Authorization header; the new strict credential rule rejects that combination. Keep #115 open until real rollout, proxy query redaction and legacy-token removal are verified.
- Real ticket single-use/TTL, concurrent logout, real PG/browser/Android, and compatibility tests remain required. Do not treat authored tests as passed. Integrate exact changed hunks against other gateway/auth work; no change to #420/#423 or main.
