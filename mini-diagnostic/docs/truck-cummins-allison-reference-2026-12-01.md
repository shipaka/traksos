# Cummins and Allison truck reference batch — 2026-12-01

Stacked on #397. Added 17 vendor SPN/FMI pairs, two exact source-address network codes and 77 Allison P/C codes. Total 96 new family-qualified keys; 1804 rows in the two truck export inventories. No claim of unique global DTCs or verified ECU communications.

Visually reviewed sources:
- [IK1201102 rev.3](https://static.nhtsa.gov/odi/tsbs/2017/MC-10129181-9999.pdf), pp.1–2: ProStar ISX coolant level, FC195/196/197.
- [IK0700072 rev.2](https://static.nhtsa.gov/odi/tsbs/2015/MC-10115497-9999.pdf), p.1: ISX15 CM2350 X101 SCR prior to February 2014, FC3167/1691/1925.
- [IK0800426 rev.2](https://static.nhtsa.gov/odi/tsbs/2014/SB-10052398-9623.pdf), pp.1–2: ISX15 in 2013 International trucks, 11 documented codes. The continued table header extraction is misleading; SPN and FC columns checked against page 1 and visual page 2. SPN 3361 FMI2 described as in this specific bulletin, not generic mapping.
- [IK1200101 rev.19](https://static.nhtsa.gov/odi/tsbs/2024/MC-11005536-0001.pdf), p.1: FC285/286, retain SA 0 as part of the manual lookup. No programming instructions included.
- [OM8491EN](https://capacitytrucks.com/wp-content/uploads/2026/01/Allison-5th-6th-gen-Controls-Manual_3000-and-4000-Series.pdf), cover and pp.119–124 (table 6-2): Allison 3000/4000 5th/6th generation. Short independently authored labels only; no operating restrictions or service procedure copied. Additional pages deferred.

A DEF supplier document containing confidentiality language was not used. Stationary/marine engine manuals not treated as truck profiles. Source use/rights review still needed before commercial distribution.

Five master-only links added to TechBase catalogue. TruckReferenceExport dynamically includes new entries, but server ingestion and production sync remain pending. Tests added for exact format, count, source address and cross-family separation. No layout or firmware changes; no manual CI rerun or merge. Physical validation required.
