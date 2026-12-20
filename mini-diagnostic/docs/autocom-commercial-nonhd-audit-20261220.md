# Mini · commercial model name leads outside the HD prefix (20 December 2026)

#447/#432. Follow-up to #2113; trucks and cargo vans only in the intended
product scope. This is a conservative **catalog-name audit**, not new
vehicle support. No passenger procedures or help/picture payloads read,
no transmission, no inferred vehicle class or command bindings.

## Source and actual extraction

The ordinary Scan.mdb active usage map and all 2,912 queue rows were
validated independently against full key (protocol, Sim, SystemId, init
digest) and each of 3,532 source-row refs. No older-only source keys or
silent evidence downgrade. Source MDB SHA-256:
12117e6c7ef0763fe18a1e78acb950b2266f35c21818accdb6bd895199673772.

The 855 existing HD-prefix keys are unchanged. Of the 2,057 additional
catalog keys, conservative exact maker/model token patterns identify:

| Name clue | Full keys | Source rows | Model name help files | Connector filenames |
|---|---:|---:|---:|---:|
| Ford Transit | 21 | 21 | 11 | 7 |
| Renault Trafic | 8 | 8 | 2 | 9 |
| Mercedes-Benz Vito | 1 | 1 | 0 | 8 |
| Volkswagen Crafter | 4 | 7 | 2 | 8 |
| Total | 34 | 37 | 15 | 32 |

The 34 keys have 25 distinct protocol names. This is an independent
candidate queue, **not an increase in proven truck routes or 34 new
read/erase commands**. These model families include mixed-use/passenger
variants; the catalog name alone does not establish a cargo version.
Renault is a model-name clue, not attribution to the Renault Trucks division.

Two Tourneo-named keys and two Mercedes towing-module-named keys are
explicitly excluded (the latter do not establish an independent trailer
EBS/ABS module). 2,019 other keys contain no matched explicit model-name
clue under the bounded rules; not evidence that they are all passenger or
that other trucks are unsupported. No payload, profile keys or commands
for excluded categories are output. Do not mix the 34 candidates into the
existing 855 or 38 trailer modules without distinct scope and route evidence.

## New model-name resource leads

Only standard ZIP directory metadata is inspected for explicit
manufacturer/model names; no HTML/picture payload read. Selected help
filenames all match by exact casefold stem to resource-map entries.
Small and large connector copies deduplicated by filename. The other
12 model families have the following leads, but no named profile under
this method:

| Commercial model name | Help name clues | Connector name clues |
|---|---:|---:|
| Citroën Jumper | 3 | 8 |
| Fiat Ducato | 4 | 6 |
| Mercedes-Benz Sprinter | 5 | 8 |
| Nissan Cabstar | 0 | 3 |
| Nissan Primastar | 0 | 4 |
| Opel Movano | 6 | 3 |
| Opel Vivaro | 17 | 6 |
| Peugeot Boxer | 0 | 5 |
| Renault Master | 1 | 7 |
| Toyota Hiace | 0 | 3 |
| Volkswagen Caddy | 0 | 13 |
| Volkswagen Transporter | 0 | 10 |

Total 16 model-family name clues, 51 exact filename-to-help-ID matches
and 108 distinct connector filename clues in this pass. Some commercial
connector clues overlap the previous all-brand inventory; they must not
be added naively. No generation, pin, CAN speed, module, model version,
or protocol determined by these filenames. Exclude Viano and Tourneo
name tokens. Names such as generic dynamic or master-switch variants
do not qualify by substring. No trailer module promoted.

## Reproduce

    python tools/autocom_commercial_nonhd_audit.py --mdb /private/Scan.mdb --queue /private/Mini-All-2912-active-clear-catalog.csv --resource-map /private/resource_mappings.txt --help-zip /private/serial_help.zip --plugs-zip /private/plugs.acz

Optional --output-dir for a new private directory produces candidate keys,
model rows, help references and deduplicated connector filename references.
8 focused synthetic tests cover exact token/mixed-use scope, excluded
categories, source-row and key mismatches, downgrade prevention, directory-
only inspection, duplicate selected references and family-only joins.
No vendor datasets, binary commands or procedure contents committed.
New exact read bindings = 0, erase bindings = 0. Existing observed Actros
evidence and separate trailer matrix unchanged. Need explicit cargo
variant, physical ECU and selected procedure reference to promote any row.
