# Autocom · active vehicle/part catalog and all-profile acquisition worklist

20 December 2026 · #447/#432. Offline ordinary Jet records only. No protected table decoding, program execution, inferred diagnostic procedures or TX.

## New source extraction

The supplied Scan.mdb has SHA-256 `12117e6c7ef0763fe18a1e78acb950b2266f35c21818accdb6bd895199673772`. In addition to the already checked six-column profile table at page 323, the new reader verifies the nine-column table definition at page 18, including the column names `ID, Märke, Modell, Motor, ArtNr, System, Effekt, Volym, ModellNr`, their types and order. The inline usage map contains 236 data pages belonging to table 18. All **7,558** records match the independent declared count and have unique row IDs; no recovery of deleted rows. The reader validates field boundaries, null mask, literal UTF-16LE text and optional binary volume separately.

The source contains four make labels after trimming the trailing whitespace variant of Skoda; original literal values are preserved for lookup. No inference of newer models, production dates, or an exact ECU identity.

| Make label | Active records | Candidate profile section from model-code prefix only |
|---|---:|---|
| Audi | 2,791 | 002 |
| Seat | 988 | 015 |
| Skoda | 569 | 022 |
| VW | 3,210 | 017 |
| Total | 7,558 | Four sections |

78 distinct make/model combinations, 73 full model codes, 5,592 distinct nonempty exact part-number strings; 20 records have no part number. 1,362 part strings appear in multiple rows, 1,312 in multiple distinct make/model/engine/model-code contexts. A part lookup is therefore a **candidate list**, not a unique vehicle/profile selection. The new reader can look up an exact case-sensitive part locally without copying the original table into Git.

## Crosscheck against all 2,912 profiles

The active profile table and supplied private queue were validated row by row, by exact full key (protocol, Sim, catalog SystemId, init), digest and all 3,532 source references. Queue SHA-256 `23cc8b0ca9a106ebd6076d357ce2e26e24febec86deaee8c3f2cd8f8c6143d48`.

- 2,912 unique profiles, 855 HD-prefix and 2,057 other catalog; 37 sections, **526 profiles present in more than one section**.
- 4 model-code prefixes coincide with profile section codes. 83 distinct profiles occur in those sections, including 19 also present in other sections. The section totals overlap; this does not bind even one full profile to a model.
- Literal nonempty part-number to catalog SystemId matches: **0**; part to protocol name: **0**; full model code to catalog SystemId: **0**. No exact join through these three fields.
- 500 profiles have literal init placeholder; 291 distinct nonplaceholder init values; 2,248 profiles share an exact nonplaceholder init with at least one other full key. Neither a shared header nor a prefix is a procedure binding.
- The complete private acquisition worklist emits every key exactly once, **HD first**, retains every section/source row and original init family, counts exact nonplaceholder init group size, classifies the existing SystemId text shape, and retains NO_EXPORT. It does not merge multiple full profiles on matching init or brand labels.
- Section report includes HD counts and per-family/address-text shapes. These are source text classes, not proven physical routes, protocol permission, or pinout; no automated probing for K-line or CAN enabled.

## Reproduce

```sh
python tools/autocom_vehicle_catalog_worklist.py --mdb /private/Scan.mdb --queue /private/Mini-All-2912-active-clear-catalog.csv
python tools/autocom_vehicle_catalog_worklist.py --mdb /private/Scan.mdb --queue /private/Mini-All-2912-active-clear-catalog.csv --include-profile-keys
```

Add `--part` with an operator-supplied exact part string for local candidates. Default output is aggregate only; optional full-key worklist and part lookup are intended for local private use and are not committed. Tests check table definitions/map, malformed records/nulls/numeric fields, exact source identities, cross-section deduplication, ambiguous part lookup and failure on evidence downgrade.

## Remaining source requirement

This pass extracts real vehicle/part metadata, not hidden E/R procedure records. It covers four makes in the supplementary model table only, not the complete truck fleet. No new clear rows, no new full OEM clear bindings and no physical vehicle acceptance. Previous provider-contract work identifies the missing concrete provider or authorized readable E/R export as the remaining source for procedure bytes; the worklist is ready to bind that evidence by exact key/row as it becomes available. Do not equate exact part matches or source-section hints with erase authorization.
