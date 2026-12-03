# Insurance queue integration (#299)

The existing partner cabinet reads the server page API instead of filtering the legacy capped array. Action, working, all and closed map to explicit SQL groups before LIMIT. Each response contains counts for the same search snapshot, independent of page. Legacy active/history and admin response remain compatible. Literal, bounded search covers request ID, plate, make and model. The partner projection excludes full insurance details; the case detail remains separately authorized.

The existing card and legacy status actions remain unchanged. Search is explicit; filters reset to page one. Missing/invalid responses are errors, never zero balances or evidence of empty history. Pages are live offset snapshots, so concurrent updates can shift rows across pages. Search counts are identified as filtered. Old clients and the separate chat/administrative registry UI remain on their previous contract for now.

Before release: real PostgreSQL and HTTP integration, current combined CI, real browser/Android acceptance (including old intercepted queue fixtures), account/role/session switch, out-of-range pages, parallel assignment changes, permission revocation and query/index cost. No tariff, financial policy or production deployment changes.
