# SHACMAN stage 5 — 2026-12-06

46 additional source-scoped records: chassis module 18, WISE13A 18, Yuchai ECI 10. Explicitly retained DTC/SPN/FMI identifiers; no inferred nominal values or fitments.

- SHACMAN_CHASSIS_NBR_REFERENCE: https://nbru.ru/diagnostika/sistemy/intellektualnyy-modul-shassi/?pg=2
- WEICHAI_WISE13A_EXTENDED: https://nbru.ru/diagnostika/sistemy/dvigatel-weichai-wise13a/?pg=5
- YUCHAI_ECI_REFERENCE: https://nbru.ru/diagnostika/sistemy/dvigatel-yuchai-eci/?pg=5

CI of parent: 774 unit tests, 2 failures at fixed inventory assertions. Updated model and bulletin totals (1390, 2701) and explicit new family source allowlist, retained original source, uniqueness and model checks. Added stage 5 coverage tests. New run required. No main merge or server publish.
