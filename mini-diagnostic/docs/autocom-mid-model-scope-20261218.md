# MID namespace and model scope — 2026-12-18

Related: #432, #447, #1204. Independent local source audit + historical public reference, not a live implementation.

## Reproducible result

Run the new local-only audit against a lawfully held semicolon-delimited candidate export. It validates source-only provenance and identifies a delimiter-bounded decimal MID token in explicitly named Volvo/Volvo Bus/Renault protocol families. It does not interpret other catalog IDs. The audit never emits names of source profiles or raw rows.

    python mini-diagnostic/tools/autocom_mid_namespace_audit.py LOCAL_CANDIDATES.csv
    cd mini-diagnostic/tools
    python -m unittest -v test_autocom_mid_namespace_audit

Local result on 1,102 records: 347 explicit MID labels have an exactly equal two-digit hexadecimal SystemId; 31 distinct MIDs, no differently encoded IDs or conflicting explicit MID values. Among the recognized name families, 381 further records have no MID token; 374 records are outside these name families. These 755 rows are not classified as MID by this method. The equality is between two catalog fields, not between catalog and physical capture.

Counts by literal brand code:

| Code | Explicit/equal | No explicit MID |
|---|---:|---:|
| 050 | 57 | 128 |
| 051 | 98 | 92 |
| 061 | 141 | 76 |
| 111 | 51 | 85 |

For example, hexadecimal 80 is decimal 128; 88 is decimal 136. A4 is decimal 164, which is an explicitly named MID in the bus catalog; it is not evidence that the A4 target in an unrelated Mercedes KWP session is the same controller. Do not treat 29-bit IDs, placeholders, unnamed short values or catalogue brand codes as a universal wire address.

## Independent model anchors

The public Autocom 2010 R3 application list is an historical original-scanner compatibility reference. It identifies model year and system designations; it does not expose a database join key to the newer local Scan.mdb or a physical protocol selector. Model year does not equal manufacture year.

- [MAN TGX MY2009, p. 136](https://www.crypton.co.za/CDE/AutoCom/Application_list_TRUCKS.pdf#page=136): EDC7 / EBS5 / V27 / ZBR2 and instruments.
- [Mercedes Actros MP III MY2009, pp. 176–177](https://www.crypton.co.za/CDE/AutoCom/Application_list_TRUCKS.pdf#page=176): selected known groups, e.g. MR/BS/GM. No extrapolation to MY2013.
- [Scania R MY2009, p. 328](https://www.crypton.co.za/CDE/AutoCom/Application_list_TRUCKS.pdf#page=328): EMS, coordinator, gearbox, brakes and suspension (variants matter).
- [Volvo FH MY2009, pp. 432–433](https://www.crypton.co.za/CDE/AutoCom/Application_list_TRUCKS.pdf#page=432): includes engine MID128 and braking MID136, historical 8-pin connector.
- [Renault Premium DXi MY2009, pp. 272–273](https://www.crypton.co.za/CDE/AutoCom/Application_list_TRUCKS.pdf#page=272): corresponding MID128/MID136, historical 16-pin connector.

Together these anchor 31 independently condensed system hints across 5 selection families in the existing ECU-profile dialog. They are shown only when the exact selection and input year match that historical reference, and explicitly explain that physical ECU, actual MY, protocol and electrical route remain unestablished. The source listed variants are not automatically installed equipment. A MID label does not force any protocol choice. No live profile is added, no change to the safety/route policy, no claims of DTC read readiness.

## Additional local observations

Name tokens can narrow investigation but are not model foreign keys. A separate exact underscore-delimited model-token comparison in the local export found 9 TGX records, 1 FH4, 2 FM, and 2 records mentioning both Premium and Magnum. That is 14 distinct records under these criteria, not identification of all fitments. The model-year list can corroborate some *system names* (e.g. EDC7, EBS5, COO6), but cannot select one variant or prove identity between versions. There was no exact Actros model token and no old MR/BS/GM profile-name match under the tested narrow token patterns. The recorded Actros evidence stays separate. An authorized table/schema export is still needed for a reliable model FK join.

7 synthetic Python tests passed and actual-source assertions matched. Four Android unit tests cover model and year isolation, rendering of MID, and unchanged empty live-profile registry. Android compilation/device acceptance pending CI. No source database, archive contents, or captured bytes committed.
