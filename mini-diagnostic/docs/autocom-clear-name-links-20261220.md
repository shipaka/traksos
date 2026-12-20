# Clear procedure source audit — complete anchored catalog (20 December 2026)

Related: #447, #432, #2061, #2064, #2066. Read-only research; no new
diagnostic transport, execution, profile authorization or erase command.
The private input is the full anchored catalog, not a decoded E or R table.
See `autocom-full-scan-catalog-20261220.md` for reconstruction and source identity.

## Exact name probes

The input contains 2,912 current distinct profile keys / 2,501 protocol names,
855 HD and 2,057 other catalog profiles. Two older-only physical records are
explicitly excluded (not silently promoted).

* Seven SDF databases and the open resource mapping text: no bounded exact
  catalog name in ASCII or UTF-16LE. The same probe on the physical Scan.mdb
  finds all 2,501 names covering all 2,912 current profiles, a positive control.
  Literal probing does not parse the SDF format or rule out a different
  representation, indirection or opaque storage.
* Ten supplied DLLs: inspect the open CLR metadata identifier heap and actually
  referenced user string tokens (decoded ldstr instructions). 35,130 method
  bodies, 35,075 fully parsed, 55 unparsed (8/19/28 in the three VCI DLLs);
  diagnosis.dll alone 30,347 fully parsed. Zero exact identifier or referenced
  literal name links. This is not a search of every possible runtime value;
  in particular it cannot evaluate concatenations or external provider calls.
* Five archive directories (14,255 member entries including the duplicated
  plugs archive): no exact profile stem or explicit full-profile underscore
  prefix. This is a directory-name search, not a search of encrypted contents
  or a correlation to a different resource naming convention.
* No independent exact name lead. No per-profile clear row was extracted
  and an absent name match does not mean that erase is unsupported.

The existing static audit in #2059 independently identifies dispatch via
`eraseDTCFromEcu` and `getEraseFaultCodeCmds` (`e_cmds`), separate `r_cmds`,
and external data-provider interfaces. The observed Actros acknowledgements
and generic service implementations do not bind the 2,912 catalog keys.
A filename search of the user's uploaded executable items returns two driver
installers, not the diagnostic application executable; further provider
implementation or a supported, authorized protocol export is needed. This is
a limitation of available evidence, not proof that the program cannot erase.

## Exact-init research prioritization

Out of the 2,912 anchors, 500 have the literal init placeholder *, which is
excluded by its SHA-256 (not by the first-field label, which also occurs on
non-placeholder strings). The remaining 2,412 yield:

| Grouping | Groups | Multi-profile groups | Profiles in multi-profile groups | Largest |
|---|---:|---:|---:|---:|
| Exact init digest | 291 | 127 | 2,248 | 495 |
| Exact init digest + Sim + catalog ID | 1,100 | 449 | 1,761 | 58 |

This identifies the repeated initialization evidence, not shared erase
procedures. Even the stricter key admits up to 58 different profiles.
The complete profile key/source row and E/R sequences with conditions are
required for any merge of procedure evidence. Use the independent
`autocom_clear_export_compare.py` comparator with a supported export;
a real ECU test remains distinct from static/imported evidence.

## Reproduce locally

```sh
python tools/autocom_clear_name_links.py \
  --catalog /private/Mini-All-2914-clear-catalog.csv \
  --dll /private/autocom/*.dll \
  --archive /private/autocom/*.acz /private/autocom/serial_help.zip \
  --raw /private/autocom/*.sdf /private/autocom/Scan.mdb /private/autocom/resource_mappings.txt
cd tools
python -m unittest test_autocom_clear_name_links
```

No vendor command table, names list, raw capture, method bodies, credentials
or provider payload is committed. JSON output contains aggregated evidence,
source digests and any exact name-to-method leads supplied by local input.
Physical ECU acceptance unchanged.
