# Endurant HD index reference batch — 2026-12-01

Source: [Eaton Cummins TRTS0950 EN-US, November 2026-B, fault index](https://productinfo.serviceranger4.com/books/TRTS0950/lang/en-us/section/TS0950FCIndex). 126 FC group labels, 763 exact family-qualified SPN/FMI pairs. Original short Russian subsystem labels, not copied procedures or per-FMI root causes. Exact membership from index; FC250 SPN33 FMI31 appears in a separate chapter but not the index, so held out pending revision reconciliation. No extrapolation across other transmissions or addresses.

New data automatically included by existing TruckReferenceExport adapter: 1179 vendor pairs + 529 bulletin keys = 1708 export rows (separate formats, not globally unique DTCs). No server ingestion/deployment. Source usage rights review before production distribution. No ECU I/O, no layout/firmware changes. Tests added; CI pending. Stacked on #396; do not merge until required checks pass.
