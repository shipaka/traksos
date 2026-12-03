# Verified repair export — 2026-12-04

PR #477, run 47183607776: all three mini jobs successful (demo, bench-firmware, reference-export). Server check 47183608014 successful. Export parity confirmed 5588 rows, 4678 with repair guidance, 118 with measurements, 131 with wiring, 111 with reviewed-page flag. Remaining 910 are excluded by current exact-reference eligibility rules. Guidance is not proof of ECU compatibility or completed physical repair. Prioritize manufacturer-specific measurement and wiring evidence.

Main application Android smoke run 47183607965: debug and API 29 successful, API 35 failed; no merge authorized while checks are red.

This change preserves parity report in the research artifact and resolves signing snapshot input relative to npm INIT_CWD, falling back to workspace cwd. Absolute key path and repository exclusion remain unchanged. No signing keys, signed pilot APK, deployment or vehicle tests performed. New changes require CI.

## Main integration follow-up

PR #481 is merged at 0617a50e0c67b1a5b7350e3d2019f932ac0e0fcb. Main push Mini demo 47207956094 and Android 47207956102 succeeded; general server check 47207956114 was still running when reviewed. This branch carries only the three outstanding #485 changes onto that exact main revision. Independent Autocom research #473 has diverged and must be reconciled separately; do not overwrite newer main files. No deployment, publication or signing performed.
