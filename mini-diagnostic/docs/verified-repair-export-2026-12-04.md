# Verified repair export — 2026-12-04

PR #477, run 47183607776: all three mini jobs successful (demo, bench-firmware, reference-export). Server check 47183608014 successful. Export parity confirmed 5588 rows, 4678 with repair guidance, 118 with measurements, 131 with wiring, 111 with reviewed-page flag. Remaining 910 are excluded by current exact-reference eligibility rules. Guidance is not proof of ECU compatibility or completed physical repair. Prioritize manufacturer-specific measurement and wiring evidence.

Main application Android smoke run 47183607965: debug and API 29 successful, API 35 failed; no merge authorized while checks are red.

This change preserves parity report in the research artifact and resolves signing snapshot input relative to npm INIT_CWD, falling back to workspace cwd. Absolute key path and repository exclusion remain unchanged. No signing keys, signed pilot APK, deployment or vehicle tests performed. New changes require CI.
