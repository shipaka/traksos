# CDP hardware and professional research integration — 2026-12-04

Reconciled #461 and #462 at exact head bf6af710df134dea2382718744ecdd2864525d13 against main 0617a50e0c67b1a5b7350e3d2019f932ac0e0fcb. All 24 paths are new research-only files; none overwrite main. Preserved original Git blobs. No runtime, firmware, app permissions, active route, license, signing or production change.

Evidence reported by the research branch: 264 distinct RSSplus displayed SID/FMI pairs, 38 dotted ELEX extension codes, 46 third-party relay observations, 25 cable entries, 24 location entries and 4 Haldex routes. These are not verified executable profiles or imported production DTCs. Keep held rows held; check duplicates and exact ECU/source scope before shared catalog promotion. No hardware verification performed during this integration.

Next engineering step: explicit offline journal failure classification, then real read-only reference captures and route validation. Existing live-read and clear gates remain unchanged. Do not equate identity replies or silence with successful ECU DTC reading. #486 and #487 pending CI separately.
