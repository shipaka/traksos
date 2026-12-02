# P12-04 P — conditional consumption at evidence write

C now uses INSERT SELECT from the O intent row: exact organization, owner,
vehicle, sheet/revision, actor, request, membership and vehicle scope, current
expiry, stored review equality, explicit action, unused intent and current
line predecessor must match. Canonical locks and O's independent live approval
and session/command hash verification remain mandatory. No alternate write path.
Existing unique root/successor/request/intent constraints resolve concurrent
collisions. ON CONFLICT DO NOTHING produces a conflict, not a success or a
different request. The exact replay path still returns an existing receipt
without consuming another intent.

O records creation and expiry from one database clock stamp to avoid
inconsistent timestamps. Candidate DDL adds a BEFORE INSERT gate that sets the
actual recorded time and checks intent expiry, scope and approved payload.
This is insert-time, not commit-time expiry; trigger errors roll back the
transaction and are not mapped to successful responses. A lost response or
conflict requires authorized receipt lookup or explicit exact replay, never
automatic replacement of the request key.

DDL is inactive; review trigger privileges/search_path, schema constraints,
current canonical locks, timeout and concurrent transaction behavior in real
PostgreSQL before enabling. Existing C/J/O mock providers do not prove DB
rollback, expiry or uniqueness. Two new mock scenarios plus updated issuer
SQL assertion authored, not run/typechecked. No app mount or migration applied.
