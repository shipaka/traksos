# Dispatch server supplement #432
Base b31913c5e7bc4e12dd1066a50e1bf5c8eca4eeff; coordination 7529633865. Does not replace #838.
- DISP-06: use actual dispatch/accepted/arrived timestamps and approval event outside the last-five-event window. Unknown search anchor does not imply a long search from order creation.
- DISP-07 PARTIAL: compute known operational attention before limiting to 100, include active_total; remaining work: show coverage and implement full filtered/paged server reads for live and separate all-orders queue. Hints for en-route and work remain inactivity hints, not established lateness.
- DISP-08: case_root_id is returned from authoritative order row.
- Tests: extended existing PostgreSQL integration test for priority and actual link; added pure stage tests. No local execution or production changes. Full exact-head CI and browser acceptance required. After #838 merge, check final combined UI and add coverage UI/pagination separately; do not mark DISP-07 accepted.
