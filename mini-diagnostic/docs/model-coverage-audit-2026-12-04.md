# Vehicle model coverage and research backlog — 2026-12-04

Input: pinned server/data/vehiclesdb_2026_11_11.json and vehiclesdb_truck_evidence_2026_11_11.json, VehiclesDB 2026.11.11, CC BY 4.0, https://vehiclesdb.com. All 1213 truck records (111 makes) have matching evidence keys. Source contains registration-derived labels, older/specialized/non-road and potentially misclassified vehicles; these are not verified model generations or years. Only category truck used; no passengers, vans or buses imported from their separate categories. Merge is case-insensitive within each manufacturer, exact legacy names retained; Ural/Урал and Renault/Renault Trucks display mapping only, not electronics mapping. Other makes remain distinct. Preserve attribution and upstream notices in Android assets and selection credits.

## Inventory snapshot

- 1382 selectable truck model/family/registration labels, 120 makes after combining the existing selector, #510, new OEM supplement and the registry.
- 109 selected catalogue model/family names from 7 trailer manufacturers. No trailer data in VehiclesDB import. Not a complete global trailer catalogue.
- 140 truck positions with at least one linked named reference, scoped code manual or observed report; 1242 without a direct link in this first index. This is not a count of all available DTC or ECU configurations.
- All physical diagnostic routes remain unverified; no automatic addresses, relays, PIDs, pinout or transmission added.

The TSV lists every selector row and the initial coverage snapshot, including gaps. It counts only exact model/family links in TruckFamilyReferenceCatalog, #510 Kamaz candidates, specifically scoped DAF XF105 / Renault Premium reports, plus explicitly scoped Mercedes GS/EPS (Actros/Axor/Atego), DAF CF65/75/85 EBS2, Volvo VN MID140 and International Cummins bulletins. The latter are observations, not complete manufacturer dictionaries. Manufacturer-wide references, generic J1939, shared vendor DTC and parameter graph catalogues are **not** counted as model-specific. 'not_indexed' = needs review/linkage, not proof of absence. Parameters, wiring, connectors and illustrations are not exhaustively audited. Update this snapshot as references are added; the Android dialog computes current reference counts from existing catalogues.

## OEM supplements and illustration source index
- Ural: https://uralaz.ru/models/all/ and https://uralaz.ru/service/docs/ (manuals and wiring documentation; review exact edition before linking a pinout).
- Shacman: https://www.shacman.com/site/Site.htm and https://www.global.shacman.com/company-profile
- JAC: https://jacen.jac.com.cn/models_list/
- Foton: https://foton-global.com/about-foton/whoweare.html , https://foton-global.com/electromobility.html , https://foton-global.com/news/baic-foton-appears-at-multiple-overseas-auto-shows.html
- HOWO: https://lvyes.sinotruk.com/sinotruk/syx/index.html
- FAW: https://www.faw.com/fawen/ppycp7968/467313/467307/627740/index.html , https://www.faw.com/fawen/ppycp7968/467313/467307/627746/index.html , https://www.faw.com/fawen/ppycp7968/467313/467307/627731/index.html
- DAF XF 105: existing scoped report in TruckBulletinCatalog.
- Schmitz Cargobull: https://www.cargobull.com/en/products
- Krone: https://www.krone-trailer.com/
- Kögel: https://www.koegel.com/en/product-overview/
- Wielton: https://wielton.com.pl/produkty-wielton/
- Тонар: https://tonar.info/catalog/magistralnye-polupritsepy
- Fliegl: https://fliegl-trailer.com/products
- Chereau: https://en.chereau.com/refrigerated-vehicles/semi-trailers/
- Tonar dump trailers: https://tonar.info/catalog/samosvaly-i-otraslevye-resheniya ; Chereau SmarTrailer: https://en.chereau.com/the-smartrailer-range/ ; Fliegl submodels: https://fliegl-trailer.com/products/platform-trailer/side-panel-semi-trailers and https://fliegl-trailer.com/products/low-loader/semi-low-loader.

Catalogues contain photos; images are not copied or licensed by this work. Physical module selection remains separate from vehicle/model. Further research priorities: exact ECU ID, year/market/engine, electrical diagrams, connector identification, DTC revision and repair instructions, parameter mappings/units/limits, reference Autocom exchange, physical acceptance. Never infer one from another.

## Module-level audit

The model TSV includes nine separate columns for named reference counts by system; additional Kamaz candidates remain separately counted, not assigned to a guessed system. Trailer module TSV lists 38 research targets; 17 have an explicitly linked display-code edition and 21 lack that association. This does not mean they have no independent manual: e.g. Knorr G2 has separate examples and preliminary editions not linked by ReferenceSelection. Review applicability before adding links. No physical route verified.

## R2 — named component expansion

90 new factual named references on 35 model labels, 29 previously unlinked. OEM engine options remain powertrain-family references; third-party ECU names are candidates scoped to the stated variant. No DTC, PID, pinout or I/O is inferred. Source ledger is in model-reference-r2-2026-12-04.md.

## R3 — regional variants

157 named records, including 28 controller/system names and 129 powertrain references; 48 new model labels, 66 newly linked labels. Each source and scope recorded in model-reference-r3-2026-12-04.md. No live support implied. Trailer module/part link work is separately tracked by #524; no changes to its files. Ural OEM wiring and manual index retained as research sources, not verified connector maps.

## Brand summary (truck labels / with named or scoped evidence)

| Manufacturer | Labels | Linked | Unlinked |
|---|---:|---:|---:|
| Mercedes-Benz | 227 | 5 | 222 |
| Scania | 214 | 5 | 209 |
| Volvo | 90 | 10 | 80 |
| DAF | 63 | 13 | 50 |
| КамАЗ | 57 | 7 | 50 |
| IVECO | 48 | 2 | 46 |
| Isuzu | 48 | 9 | 39 |
| Kenworth | 44 | 0 | 44 |
| Ford | 41 | 0 | 41 |
| MAN | 40 | 5 | 35 |
| Chevrolet | 39 | 0 | 39 |
| Renault Trucks | 38 | 10 | 28 |
| МАЗ | 27 | 27 | 0 |
| Hino | 20 | 5 | 15 |
| Foton | 19 | 13 | 6 |
| Fiat | 18 | 0 | 18 |
| Dodge | 16 | 0 | 16 |
| Mack | 16 | 0 | 16 |
| Bedford | 14 | 0 | 14 |
| Western Star | 12 | 0 | 12 |
| GMC | 11 | 0 | 11 |
| International | 11 | 3 | 8 |
| JAC | 10 | 6 | 4 |
| Mitsubishi Fuso | 10 | 0 | 10 |
| Shacman | 9 | 9 | 0 |
| Freightliner | 9 | 0 | 9 |
| Урал | 8 | 2 | 6 |
| FAW | 8 | 4 | 4 |
| HOWO | 7 | 1 | 6 |
| Demag | 7 | 0 | 7 |
| JCB | 7 | 0 | 7 |
| Nissan | 7 | 0 | 7 |
| Scania-Vabis | 7 | 0 | 7 |
| Sisu | 7 | 0 | 7 |
| Volkswagen | 7 | 0 | 7 |
| Ram | 6 | 0 | 6 |
| Toyota | 6 | 0 | 6 |
| Leyland Daf | 5 | 0 | 5 |
| Liebherr | 5 | 0 | 5 |
| Ud | 5 | 0 | 5 |
| Dongfeng | 4 | 1 | 3 |
| Land Rover | 4 | 0 | 4 |
| Leyland | 4 | 0 | 4 |
| Spierings | 4 | 0 | 4 |
| Tadano | 4 | 0 | 4 |
| Terberg | 4 | 0 | 4 |
| Daimlerchrysler | 3 | 0 | 3 |
| Foden | 3 | 0 | 3 |
| Ginaf | 3 | 0 | 3 |
| Hummer | 3 | 0 | 3 |
| Hyundai | 3 | 0 | 3 |
| Mecalac | 3 | 0 | 3 |
| Peugeot | 3 | 0 | 3 |
| Sterling | 3 | 0 | 3 |
| Stx | 3 | 0 | 3 |
| Terex | 3 | 0 | 3 |
| Wacker Neuson | 3 | 0 | 3 |
| Zil | 3 | 0 | 3 |
| SITRAK | 2 | 2 | 0 |
| Ford Trucks | 2 | 1 | 1 |
| Austin | 2 | 0 | 2 |
| Bucher | 2 | 0 | 2 |
| Caterpillar | 2 | 0 | 2 |
| Citroën | 2 | 0 | 2 |
| Daimler | 2 | 0 | 2 |
| Erf | 2 | 0 | 2 |
| Krismar | 2 | 0 | 2 |
| LDV | 2 | 0 | 2 |
| Monza | 2 | 0 | 2 |
| Peterbilt | 2 | 0 | 2 |
| Saxas | 2 | 0 | 2 |
| Schwing | 2 | 0 | 2 |
| Sinotruk | 2 | 0 | 2 |
| Steyr | 2 | 0 | 2 |
| Tatra | 2 | 0 | 2 |
| Agrale | 1 | 0 | 1 |
| Albach | 1 | 0 | 1 |
| Alexander Dennis | 1 | 0 | 1 |
| Am General | 1 | 0 | 1 |
| BMC | 1 | 0 | 1 |
| BYD | 1 | 0 | 1 |
| Chrysler | 1 | 0 | 1 |
| De Soto | 1 | 0 | 1 |
| Dennis Eagle | 1 | 0 | 1 |
| Eder Gmbh | 1 | 0 | 1 |
| Etalmobil | 1 | 0 | 1 |
| Faun | 1 | 0 | 1 |
| Faun Umwelttechnik | 1 | 0 | 1 |
| Fordson | 1 | 0 | 1 |
| Grove | 1 | 0 | 1 |
| Haller Benelux | 1 | 0 | 1 |
| Hanomag | 1 | 0 | 1 |
| Hydrema | 1 | 0 | 1 |
| Lamar | 1 | 0 | 1 |
| Lincoln | 1 | 0 | 1 |
| Magirus-Deutz | 1 | 0 | 1 |
| Maxus | 1 | 0 | 1 |
| Mazda | 1 | 0 | 1 |
| Mitsubishi | 1 | 0 | 1 |
| Multicar | 1 | 0 | 1 |
| Opel | 1 | 0 | 1 |
| P & H | 1 | 0 | 1 |
| Pegaso | 1 | 0 | 1 |
| Sany | 1 | 0 | 1 |
| Saurer | 1 | 0 | 1 |
| Schmidt | 1 | 0 | 1 |
| Setra | 1 | 0 | 1 |
| Spier | 1 | 0 | 1 |
| Tadano Faun | 1 | 0 | 1 |
| Tesla | 1 | 0 | 1 |
| Thwaites | 1 | 0 | 1 |
| Tsd | 1 | 0 | 1 |
| Vauxhall | 1 | 0 | 1 |
| Volta Trucks | 1 | 0 | 1 |
| Wecon | 1 | 0 | 1 |
| White | 1 | 0 | 1 |
| Wvt | 1 | 0 | 1 |
| Xcmg | 1 | 0 | 1 |
| Yaxing | 1 | 0 | 1 |
| Zoeller-Kipper | 1 | 0 | 1 |
