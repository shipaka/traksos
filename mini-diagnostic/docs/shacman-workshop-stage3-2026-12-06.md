# SHACMAN workshop stage 3 — 2026-12-06

85 new exact code records: DCM 11, TPMS 33, ADAS 12, WISE11 18, WISE11-BOSCH 11. Prior 65 stage-2 associations checked against first-page source listings. The new references are separately scoped and independently summarized, not OEM-confirmed vehicle fitments. Existing shared Android/TechBase resolver and export are used; no server publishing implied.

- SHACMAN_DCM_NBR_REFERENCE: 11 — https://nbru.ru/diagnostika/sistemy/blok-upravleniya-dveryami-i-steklami/?pg=2
- SHACMAN_TPMS_NBR_REFERENCE: 17 — https://nbru.ru/diagnostika/sistemy/sistema-kontrolya-davleniya-v-shinah/?pg=2
- SHACMAN_TPMS_NBR_REFERENCE: 16 — https://nbru.ru/diagnostika/sistemy/sistema-kontrolya-davleniya-v-shinah/?pg=3
- SHACMAN_ADAS_NBR_REFERENCE: 12 — https://nbru.ru/diagnostika/sistemy/adas-kompleks-sistem-aktivnoy-bezopasnosti/?pg=2
- WEICHAI_WISE11_NBR_REFERENCE: 18 — https://nbru.ru/diagnostika/sistemy/dvigatel-weichai-wise11/
- WEICHAI_WISE11_BOSCH_NBR_REFERENCE: 11 — https://nbru.ru/diagnostika/sistemy/dvigatel-weichai-wise11-bosch/

Quarantine: TPMS B100417 SPN 521093 FMI 1 — source repeats position 10 and battery condition while the adjacent row refers to position 11; do not normalize by sequence. ADAS 7 first-page entries omit FMI; not inserted as exact pairs. WISE11-BOSCH first-page entries with missing SPN or truncated descriptions excluded. Source-specific associations must not be overridden by generic OBD interpretations. No new numeric tolerances or pinouts.

DCM now 29/29 rows of secondary index; TPMS 51/52, ADAS 23/30 complete pairs. These counts do not measure OEM coverage. WISE11 (18/593) and WISE11-BOSCH (11/126) are initial selections. Further expansion requires verifying sources, redistribution terms and original manuals. 
