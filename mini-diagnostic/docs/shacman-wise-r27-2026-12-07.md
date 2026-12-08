# SHACMAN R27 — WISE10 / WISE13A scoped candidate expansion

Refs #394/#432. Base e0451d94b2866a569f25322a8bf79d7896fd1479. Distinct from #694 and #697. [Research data](research-data/shacman-wise-r27-2026-12-07.json).

76 selected exact associations: 28 WISE10 page 4, 30 WISE10 page 6, 18 WISE13A page 3. Fifteen original diagnostic guidance groups. Four existing Kotlin source files checked for exact composite key overlap; zero matches. Not a complete audit of every catalog or pending branch; no globally new verified DTC count claimed.

Sources:
- https://tehvostok.ru/diagnostika/sistema/dvigatel-weichai-wise10/?p=4
- https://tehvostok.ru/diagnostika/sistema/dvigatel-weichai-wise10/?p=6
- https://nbru.ru/diagnostika/sistemy/dvigatel-weichai-wise13a/?pg=3

Secondary dealer tables, not confirmed OEM revisions. Preserve complete seven-character manufacturer token and source SPN/FMI; do not generate or reinterpret the numeric association. The textual descriptions are short editorial factual summaries; redistribution rights need review. U0113CA sensor position, U010A83 failure type and P1120F5 fault condition are unresolved. Some FMI values disagree with common SAE interpretations; retain source text, do not silently correct. WISE11 numeric namespace and WISE11 Bosch gas namespace remain separate; no new records from unavailable WISE11 page 2. WISE10 pages 7/8 and WISE13A page 4 unavailable. Existing WISE10 page 5 not re-imported. Two remote immobilization rows omitted as outside this package.

No claimed pinouts, component resistance, supply limits or VIN fitment. No active CAN, forced regeneration, emission defeat, automatic part replacement, import, offline publication or runtime changes. All rows publish=false and automaticDiagnosis=false. Readback structural validation PASS: 76 unique composite keys, source/family consistency, code syntax, SPN/FMI ranges and guidance references. CI and source/ECU validation required before integration.
