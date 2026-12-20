# Mini · All-make Autocom source reconciliation (20 Dec 2026)

#447/#432. Owner's scope: trucks, tractors, light commercial trucks and
trailers. This pass inventories source evidence by brand, not a decoded
R/E export or live driver. No passenger help bodies were opened and no
vehicle commands were transmitted.

## 855 HD full keys are not the whole truck fleet

All 1,102 source rows and 855 exact full keys validated against the
previous HD anchor and independent queue. Name-prefix groups:

| Name clue | Full keys | Explicit bus-name keys | Source rows |
|---|---:|---:|---:|
| Volvo | 415 | 210 | 552 |
| Renault Trucks | 176 | 0 | 176 |
| Mercedes-Benz | 139 | 4 | 234 |
| Scania | 81 | 1 | 96 |
| MAN | 40 | 0 | 40 |
| Unassigned supplier names | 4 | 0 | 4 |
| Total | 855 | 215 | 1,102 |

The four supplier keys are two Allison and two ZF AS-Tronic names;
they remain separate instead of guessing a vehicle marque from their
section or substring. The 215 explicitly bus-named keys are retained
for the catalogue audit, **not promoted into truck live routes**.
Neither absence of a bus prefix nor a make prefix proves vehicle class,
a model, a physical ECU or procedure. In particular these 855 records
are not all Autocom truck makes or every model.

## Reconciled all selection labels

Read the declarations of TruckCatalog, RussiaTruckSelection and
MiniTruckRegistry. The merge's literal make equality gives 139 labels:
57 curated and 82 additional external source labels. The latter include
mixed, special-equipment and unverified vehicle classes; inventory
only, no expansion of supported passenger vehicles.

| Make | HD keys | HD help HTML | Distinct commercial connector filename clues |
|---|---:|---:|---:|
| Volvo | 415 | 177 | 4 |
| Renault Trucks | 176 | 35 | 7 |
| Mercedes-Benz | 139 | 163 | 30 |
| Scania | 81 | 70 | 9 |
| MAN | 40 | 82 | 11 |
| DAF | 0 | 61 | 12 |
| IVECO | 0 | 62 | 32 |
| Mitsubishi Fuso (Mitsu HD naming clue) | 0 | 22 | 4 |
| Nissan | 0 | 6 | 6 |
| Isuzu | 0 | 3 | 3 |
| Hino | 0 | 3 | 0 |
| Ford Trucks | 0 | 1 | 0 |
| Citroën, Fiat, Ford, Opel, Peugeot, Volkswagen | 0 | 0 | 41 |

18 of the 57 curated makes have at least one of these source clues;
39 curated and 82 external-only labels have no marked source clue
under the explicit matching rules. This is a bounded search result,
not a claim that Autocom or other tools do not support the makes.
No inference from passenger manufacturer labels (e.g. Hyundai passenger
help, Mazda names, D-Max pickup filenames). Commercial plug names are
deduplicated across small/large archive directories; picture names do
not determine connector pins, electrical levels or a diagnostic route.

## Actual help/mapping lane and trailers

The provided resource mapping has 858 HD-marked keys. All 856 selected,
bounded UTF-8 HD HTML entries in serial_help.zip matched by exact stem
(casefold only) to a mapping ID; two mapping-only names lack matching
selected HTML. No page code is executed. Visible text, excluding script
and style, is searched for nearby DTC/read/erase expressions, with
filename clues kept distinct. 40 files have at least one such clue
(8 title mentions, 13 body read mentions, 31 body erase mentions;
the categories overlap). A mention may be a warning, condition, another
service or manual blink-code procedure. It is not a raw wire command.

Selected direct source review:

- Ford Cargo DCU resource 4671 describes a dedicated long-term-code
  deletion function and specific prerequisites, not generic erase.
- Mercedes EBS resource 3955 describes false-code memory, not every
  memory class. MR/SCR resource 3410 distinguishes regulatory history
  from ordinary faults; not evidence of its erasure.
- ZF AS-Tronic resource 5162 is a code-specific reset help item; do
  not generalize to all transmissions. Bosch Rexroth resource 3725
  describes active/inactive fault review via the application.
- Volvo's four title matches are manual heater flash-code help, not
  whole-vehicle CAN procedures.
- DAF two body mentions are in other function documentation and
  do not establish a distinct ordinary DTC erase command.

All 38 trailer reference module rows preserved under 8 supplier names.
66 trailer-marked help entries: 37 Knorr, 14 Haldex, 1 WABCO/ZF and
14 unspecified. Exact module-name help files for Knorr A18 (1657),
Knorr KB3-TA (1651), and Haldex MODAL (1659) concern manual read/display
procedures; their references are kept separate from part/HW/SW variants.
Remaining supplier help only provides candidate context; configuration,
EOL, actuator and parameter functions are not DTC read/erase operations.
No trailer variant authorization.

## Reproduce / output

```sh
python tools/autocom_all_brand_source_audit.py \
 --scan-zip /private/Mini-HD-Select.zip \
 --hd-queue /private/Mini-HD-clear-profile-queue.csv \
 --trailer-matrix docs/trailer-module-coverage-matrix-2026-12-04.tsv \
 --resource-map /private/resource_mappings.txt \
 --help-zip /private/serial_help.zip --plugs-zip /private/plugs.acz \
 --truck-catalog app/src/main/java/ru/traksos/minidiagnostic/TruckCatalog.kt \
 --russia-registry app/src/main/java/ru/traksos/minidiagnostic/RussiaTruckSelection.kt \
 --external-registry app/src/main/java/ru/traksos/minidiagnostic/MiniTruckRegistry.kt
```

Add --output-dir for a **new private directory**: 139 make rows, 855 exact
profile rows, 856 help references, 38 trailer module rows and 159 distinct
commercial picture filename references. Do not copy the proprietary source
files, texts, picture payloads or unknown procedures into Git.
Actual results reproduced byte-for-byte against current main registry
source (RussiaTruckSelection blob 9dc0acd, all 57 names unchanged);
remaining six checked dependencies matched main. 10 focused synthetic
tests and 738 local offline regressions passed (existing closed vehicle
worklist excluded; includes locally present prior detail tests).
New exact read bindings = 0, erase bindings = 0. Existing Actros and
generic-protocol evidence remains separate, not overwritten with
NO_EXPORT for an already-known observed exchange. No live authorization.
