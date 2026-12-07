# IVECO R1 — model and controller selection

- Existing exact model labels: 48; added 42; resulting 90. Labels are selection candidates, not unique homologated models or verified Russian-market vehicles. Preserve old selections. Scope: commercial road trucks, including Daily variants, not buses.
- 25 named system references in 5 explicitly scoped variants. Link existing 40 provisional MS6.2 SW 5.x lamp codes to two Cursor variants with source scope, not automatic ECU identification or new DTCs.
- Sources for selection: https://www.jaltest.com/en/coverage/1/2/truck/iveco/ ; https://catalog.master-sport.de/trucks/models/55/iveco ; https://motorsinc-iveco.com.mt/the-company/ ; https://www.iveco.com/global/Press/PressKits/Eurocargo ; https://www.iveco.com/france/Decouvrir-IVECO/Presse/Communiques-de-presse/2024/2024_Communique_de_presse_IVECO_-_Resultats_2023 ; https://bisonparts.co.uk/turbotech ; model labels are independently normalized, not a copied full third-party coverage table.
- EuroStar LD Cursor: https://www.jaltest.com/en/coverage/1/2/985/truck/iveco/eurostar-ld-cursor/
- EuroTrakker MP Cursor: https://www.jaltest.com/en/coverage/1/2/987/truck/iveco/eurotrakker-mp-cursor/
- Eurocargo Euro 6 (2013–2021): https://www.jaltest.com/en/coverage/1/2/5038/truck/iveco/eurocargo-euro-6/
- S-Way (2019–2025): https://www.jaltest.com/en/coverage/1/2/13604/truck/iveco/s-way/
- X-Way (2024+): https://www.jaltest.com/en/coverage/1/2/22437/truck/iveco/x-way/
- No active diagnostic commands, numeric tolerances, pinouts, unverified wiring diagrams, or changes to subscriptions. No new DTC rows, server sync or signed APK release in R1. Sources for later work: OEM edition-specific service manuals, EDC7/EDC17/MD1, brake controllers, Eurotronic/TraXon, body/ECAS. Separate code namespaces, exact revisions and measured values.
- R9 #592 and other concurrent brand PRs touch shared catalogs/tests; reconcile by content and recalculate counts before merging, never overwrite other brands. Required CI and source review before main. 
