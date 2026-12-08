# Audit #432: AIR-01–04 + INS-01–06
Source 7529507624; CLAIM 7529672583; base b31913c5e7bc4e12dd1066a50e1bf5c8eca4eeff.
- AIR-01: shared club destination now explicitly explained inside the common room (guest copy outside this package).
- AIR-02: retry precedes message list; shorter responsive log; guidance folded below working state.
- AIR-03: prompt before following private-support links with a draft; beforeunload warning for page close/reload. No draft saved to storage. Other SPA routes may still discard it.
- AIR-04: manual retry restores focus to authorized composer or read-only log.
- INS-01 partial: explicit protected-next-step instructions; no document upload endpoint added or claims of secure attachment.
- INS-02: client sender classified using request owner/requester identity, no extra contact data.
- INS-03 partial: browser unload and case back link warning, no sensitive draft persistence; other SPA navigation still open.
- INS-04: existing private chat correction route, no automatic changes to chosen offer or payment.
- INS-05: closed case hides actions/stage map; action gates use existing sent_to_partner status.
- INS-06: durable notice for assigned agent on selection/new client message via existing notifier, without message text in notice. Offline re-entry and exact notice navigation not yet proven; coordinate #834.
Browser and server regressions extended; not locally executed. Required exact-head CI before integration. No production, permission, payment or insurance provider changes.
