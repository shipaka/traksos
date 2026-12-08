# SHACMAN stage 6 — 2026-12-06

72 additional exact records: ECAS 36, Fast AMT 18, EBS 18. Existing controller families are reused. Exact DTC/SPN/FMI preserved including source-specific FMI assignments. Original manufacturer test values are not inferred. Source pages:
- SHACMAN_ECAS_NBR_REFERENCE: https://nbru.ru/diagnostika/sistemy/elektronnaya-pnevmopodveska/?pg=3 (18)
- SHACMAN_ECAS_NBR_REFERENCE: https://nbru.ru/diagnostika/sistemy/elektronnaya-pnevmopodveska/?pg=4 (18)
- FAST_AMT_EXTENDED: https://nbru.ru/diagnostika/sistemy/avtomatizirovannaya-kpp-amt/?pg=4 (18)
- SHACMAN_EBS_NBR_REFERENCE: https://nbru.ru/diagnostika/sistemy/elektropnevmaticheskaya-tormoznaya-sistema/?pg=4 (18)

New workshop orientation distinguishes high/low-side ECAS outputs, supply faults, EPM firmware/internal faults, AMT solenoid and position sensors. No channel-to-axle inference, automatic ECU matching or active actuator commands. The source index lists ECAS 170, Fast 168, EBS 1213; local family counts now 72 each. Source is a secondary index, not OEM-confirmed application. Full commercial redistribution rights remain to be confirmed before release; no server publishing implied. 
