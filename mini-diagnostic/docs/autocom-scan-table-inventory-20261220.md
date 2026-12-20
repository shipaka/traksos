# Mini · Complete ordinary Scan.mdb table inventory (20 December 2026)

#447 / #432. Offline standard Jet 4 metadata verification. No protected table
decoding, Access object execution, credential/security fields, raw database
payload publication, hidden-data recovery or diagnostic transmission.

Source SHA-256: `12117e6c7ef0763fe18a1e78acb950b2266f35c21818accdb6bd895199673772`.

The actual logical MSysObjects catalog is now checked against **every** physical
table-definition page. For each of the 13 tables, the observed column metadata,
its own usage map, mapped page ownership and active slot count are verified.
No catalog/definition disagreements, no count disagreements. The observed empty
relationship table has an independently confirmed empty inline map. System
tables are inventoried only by table name, column names and counts; their
payloads are not interpreted. Physical historical pages outside the usage map
are not promoted.

| Actual table name | Mapped data pages | Active slots | Role |
|---|---:|---:|---|
| EngineCodes | 236 | 7,558 | Existing vehicle/part catalog, not truck procedure data |
| ScanIsiIdentifier | 68 | 3,532 | Profile/initialization catalog |
| MSysObjects | 1 | 26 | Access metadata |
| MSysACEs | 2 | 85 | Access system table |
| MSysQueries | 1 | 13 | Access system table |
| MSysRelationships | 0 | 0 | Access system table |
| MSysAccessObjects | 5 | 5 | Access system objects, not a third user table |
| MSysIMEXColumns | 1 | 8 | Access system table |
| MSysIMEXSpecs | 1 | 1 | Access system table |
| MSysNavPaneGroupCategories | 1 | 3 | Access system table |
| MSysNavPaneGroups | 1 | 11 | Access system table |
| MSysNavPaneGroupToObjects | 1 | 18 | Access system table |
| MSysNavPaneObjectIDs | 1 | 16 | Access system table |

Exactly **two user tables** in this supplied database. The EngineCodes
columns are ID, Märke, Modell, Motor, ArtNr, System, Effekt, Volym, ModellNr;
the ScanIsiIdentifier columns are init, systemId, sim, prot, id, brand.
No additional ordinary user table remains in this MDB for an E/R row search.
This is not a claim about proprietary runtime storage or other databases.
Separate active-table validation confirms 855 HD full keys / 1,102 HD rows /
627 distinct HD protocol names. The other catalog records are excluded from
the requested HD procedure scope; no new passenger feature.

New verified read procedures: 0. New verified erase procedures: 0. No trailer
variant promoted. Combined with the actual Protocol.dll OBD/DTC inventory,
the remaining evidence requirement is the provider's authorized readable
selected procedure data or exact reference observations rather than another
search of these same ordinary MDB tables.

## Reproduce

```sh
python tools/autocom_scan_table_inventory.py --mdb /private/Scan.mdb
cd tools && python -m unittest test_autocom_scan_table_inventory
```

12 synthetic tests cover table catalog/definition equality, empty and
nonempty map rules, map ownership and row counts, malformed names/offsets,
duplicate tables/columns and no payload output. No vendor data committed.
