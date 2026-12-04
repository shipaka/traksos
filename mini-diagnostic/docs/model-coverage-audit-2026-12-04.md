# Vehicle model coverage and research backlog — 2026-12-04

Input: pinned server/data/vehiclesdb_2026_11_11.json and vehiclesdb_truck_evidence_2026_11_11.json, VehiclesDB 2026.11.11, CC BY 4.0, https://vehiclesdb.com. All 1213 truck records (111 makes) have matching evidence keys. Source contains registration-derived labels, older/specialized/non-road and potentially misclassified vehicles; these are not verified model generations or years. Only category truck used; no passengers, vans or buses imported from their separate categories. Merge is case-insensitive within each manufacturer, exact legacy names retained; Ural/Урал and Renault/Renault Trucks display mapping only, not electronics mapping. Other makes remain distinct. Preserve attribution and upstream notices in Android assets and selection credits.

## Inventory snapshot

- 1334 selectable truck model/family/registration labels, 120 makes after combining the existing selector, #510, new OEM supplement and the registry.
- 109 selected catalogue model/family names from 7 trailer manufacturers. No trailer data in VehiclesDB import. Not a complete global trailer catalogue.
- 36 truck positions with at least one linked named reference or scoped observed code report; 1298 without a direct link in this first index. This is not a count of all available DTC or ECU configurations.
- All physical diagnostic routes remain unverified; no automatic addresses, relays, PIDs, pinout or transmission added.

The TSV lists every selector row and the initial coverage snapshot, including gaps. It counts only exact model/family links in TruckFamilyReferenceCatalog, #510 Kamaz candidates, and specifically scoped DAF XF105 / Renault Premium reports. The latter are observations, not complete manufacturer dictionaries. Manufacturer-wide references, generic J1939, shared vendor DTC and parameter graph catalogues are **not** counted as model-specific. 'not_indexed' = needs review/linkage, not proof of absence. Parameters, wiring, connectors and illustrations are not exhaustively audited. Update this snapshot as references are added; the Android dialog computes current reference counts from existing catalogues.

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
