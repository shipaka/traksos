# Clear queue: verify live catalog membership against the source map

Related #447, #432, #2066, #2070. This verifies logical membership of the
**supplied database table**, not the availability of any ECU or procedure.

## Source-specific verification

The provided Scan.mdb has SHA-256
`12117e6c7ef0763fe18a1e78acb950b2266f35c21818accdb6bd895199673772`.
The physical audit in #2066 explicitly did not prove logical table membership.
The table definition on page 323 declares 3,532 rows. Its observed table
usage-map pointer at byte 55 resolves to page 324, slot 0, an inline
bitmap. Its 68 set pages are all data pages belonging to table 323.
Their unflagged row count independently equals the table's declared count.

| Scope | Rows | Full protocol/Sim/catalog-ID/init keys |
|---|---:|---:|
| Physical table-owner pages (149) | 7,561 | 2,914 |
| Anchored contiguous window from #2066 | 3,531 | 2,912 |
| Active table map (68 pages) | 3,532 | 2,912 |
| Physical records outside the map | 4,029 | Not active by page membership |

The active row IDs form 1781308–1784839 inclusive. Every original
anchored row is exactly present, and every full identity matches. One
additional source row, 1781308, belongs to an already-known full key:
only that profile's source row set/section list changes. The 1,102 HD
rows / 855 HD profiles remain exact. The two older-only full keys are
not in the active table, and are excluded from the new clear queue.

The former private CSV is a physical-anchor record, not overwritten.
The corrected private CSV `Mini-All-2912-active-clear-catalog.csv`
has 2,912 rows, 3,532 distinct explicit source references and
`source_membership=ACTIVE_TABLE_MAP`. For compatibility,
`catalog_state=ANCHOR_WINDOW` continues to mean the existing full
identity key was anchored; source membership is independently recorded.
No source row, identity, init digest or clear evidence is inferred
from the row count alone.

The read-only comparator of #2061 on this validated queue with no
provided plaintext E/R exports returns 2,912 NO_EXPORT, not
2,912 unsupported. No permission to transmit. The CSV remains private.

## Reproduction and safeguards

```sh
python tools/autocom_scan_active_map.py --mdb /private/Scan.mdb \
  --anchor-zip /private/Mini-HD-Select.zip \
  --prior-queue /private/Mini-All-2914-clear-catalog.csv \
  --output /private/Mini-All-2912-active-clear-catalog.csv
cd tools && python -m unittest test_autocom_scan_active_map
```

This small reader deliberately accepts only the observed Jet header,
six-column layout, inline usage-map encoding and table owner. Reject
flagged rows, foreign/missing pages, count contradiction, duplicate
rows, changed anchored identities or source refs, and unexpected
command evidence (never silently downgrade it). No deletion recovery
or protected database decoding. The physical and active scopes remain
separate. No APK, permissions, production or transport modifications.
