# SHACMAN workshop stage 4 — 2026-12-06

110 additional exact associations: OH6 54, WISE11-BOSCH 12, EVM 26, PEPS 18. Secondary service source, not a confirmed OEM specification. Use exact controller and DTC/SPN/FMI match; source-specific descriptions must not be overwritten by generic OBD. No change to live-read, clear, subscription or publication permissions.

- WEICHAI_OH6_NBR_REFERENCE: 18 — https://nbru.ru/diagnostika/sistemy/dvigatel-weichai-oh6/
- WEICHAI_OH6_NBR_REFERENCE: 18 — https://nbru.ru/diagnostika/sistemy/dvigatel-weichai-oh6/?pg=2
- WEICHAI_OH6_NBR_REFERENCE: 18 — https://nbru.ru/diagnostika/sistemy/dvigatel-weichai-oh6/?pg=3
- WEICHAI_WISE11_BOSCH_NBR_REFERENCE: 12 — https://nbru.ru/diagnostika/sistemy/dvigatel-weichai-wise11-bosch/?pg=2
- SHACMAN_EVM_NBR_REFERENCE: 18 — https://nbru.ru/diagnostika/sistemy/sistema-klimata-i-monitoringa/
- SHACMAN_EVM_NBR_REFERENCE: 8 — https://nbru.ru/diagnostika/sistemy/sistema-klimata-i-monitoringa/?pg=2
- SHACMAN_PEPS_NBR_REFERENCE: 18 — https://nbru.ru/diagnostika/sistemy/besklyuchevoy-dostup-i-zapusk/

Gas engine branch: suspected leakage suppresses routine electrical checks; do not use diesel common-rail procedures on OH6 gas-pressure/valve faults. EVM camera/radar failures are not climate-control faults. PEPS guidance only covers lawful diagnosis and no bypass, direct activation or key programming.

Yuchai EDC17 source audit: https://nbru.ru/diagnostika/sistemy/dvigatel-yuchai-edc17/ . Some examples report FMI 654, 656, 321 or 47; these cannot be represented as standard five-bit J1939 FMI. Do not mask, swap fields or invent corrected values. Need original OEM mapping or an independently confirmed proprietary format before ingestion. WISE11-BOSCH page 2 incomplete pairs excluded. Exact model/ECU fitment and sensor tolerances remain open. No server publish or CI pass claimed.
