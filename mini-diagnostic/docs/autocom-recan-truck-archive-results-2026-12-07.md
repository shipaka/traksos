# ReCAN commercial vehicle archive audit — 2026-12-07

Source: https://github.com/Cyberdefence-Lab-Murcia/ReCAN master; https://data.mendeley.com/datasets/76knkx3fzv/1, DOI 10.17632/76knkx3fzv.1; article https://pmc.ncbi.nlm.nih.gov/articles/PMC7015990/ (Zago et al., Data in Brief 29, 105149, 2020). Dataset acquired with CANtact, not CDP+. License MIT stated in repository. Raw archive bytes acquired via GitHub file API in base64, independently inflated and verified gzip CRC32 and ISIZE, then actual single raw.csv member parsed in memory. All six truck archives scanned, 722,309,120 total uncompressed tar bytes. No raw payloads or archives committed. Headerless five columns: epoch seconds, CAN line, identifier hex, DLC, binary string length exactly 8*DLC. Identifier width is evidence of format, not a separately captured IDE flag. These are counts of actual CSV rows (not paper's nominal counts). Fuso count differs by one from paper table; Piaggio experiments also differ from table. No guessed reconciliation.

| Archive under Data | Git blob SHA | CSV rows | Standard-width | Extended-width | Bus+IDs | Time span s |
|---|---|---:|---:|---:|---:|---:|
| T-1-Mitsubishi-FusoCanter/Exp-1/raw.tar.gz | cec33d61a39a1a6fd59edffe7feff9d81e6323b1 | 1798601 | 997 | 1797604 | 81 | 1857.749 |
| T-2-Isuzu-M55/Exp-1/raw.tar.gz | a64b448e3fc39b2bcbac8fd2e854db912c7ad61a | 498721 | 498721 | 0 | 22 | 946.825 |
| T-2-Isuzu-M55/Exp-2/raw.tar.gz | b7084a5e79988ed1c5901fca4c4466cb46c2e64b | 263269 | 263269 | 0 | 22 | 526.984 |
| T-3-Piaggio-PorterMaxi/Exp-1/raw.tar.gz | c8f9d535ba40782742ac0ec6c44a5789ce257516 | 1729623 | 1231995 | 497628 | 23 | 1561.765 |
| T-3-Piaggio-PorterMaxi/Exp-2/raw.tar.gz | f819dc54e9f27c8f7599e2b8891b38f0657c6269 | 450480 | 320909 | 129571 | 19 | 406.649 |
| T-3-Piaggio-PorterMaxi/Exp-3/raw.tar.gz | 9fc576763af315c0b575b7c203513562b5a2dc6e | 2795321 | 2019153 | 776168 | 23 | 2703.987 |
| Total | | 7536015 | 4335044 | 3200971 | | |

All six CRCs passed; zero malformed CSV rows under the in-memory audit. Piaggio Exp-3 had one global timestamp reversal, retained as evidence, not silently reordered. Fuso has can0 330778 and can1 1467823 rows, other archives can0 only. Width and IDs do not identify all physical protocols or ECU models. Five non-Fuso archives contained zero DM1, DM2, EA00, EC00, EB00 and standard 7DF–7EF diagnostic-range IDs under this scan; proprietary diagnostics cannot be ruled out.

## Fuso detailed pass
- J1939 PGN FECA (DM1): 3718 frames, all 8-byte frames with bytes 3–6 zero; can1 source 0x00 1860 and source 0x3D 1858. No FE CB DM2 observed. This is not a DTC health verdict; lamp/padding, version, coverage, freshness and reference report not independently validated.
- EA00 Request: 3717 three-byte requests, can1 source 0x27 destination 0x00. Requested FEE5 (1859) and FEE9 (1858). Reference meanings engine hours/revolutions and fuel consumption, respectively: https://canboat.github.io/canboat/canboat-j1939.html. Not DTC requests and not evidence of tester identity or matched replies.
- EC00 TP.CM: 3967, all control 0x20 (BAM candidates) global DA FF. can1 source 0x0F target FEE1 1859; can1 source 0x00 target FEE3 1860; can0 source 0x27 target FEEC 186; can0 source 0xEE targets FFC3 31 and FFC7 31. EB00 TP.DT: 13884; corresponding bus/source counts 5578, 7438, 558, 310. These are announcement/data-frame counts only, not assembled-session counts. No raw component ID or identifiers exported.
- OBD 7DF: 922 can0 frames, first three payload bytes 02 01 00 (standard supported-PID query candidate), no 7E8–7EF observed. No ISO-TP normal-fixed or mixed diagnostic PF DA/DB/CD/CE candidate in extended-width scan.
- Observed engine speed PGN F004: can1 source 0 185895, can0 source 0 92923. F003 can1 source 0 37174 and can0 source 0 37169. FEF2 fuel economy can1 source 0 18594 and can0 source 0 18595. FEF1 speed can0 source 0 18585 and can1 source 0x27 18578. FEEE temperature can0 and can1 source 0 1860 each. Do not mix buses, even when source addresses coincide. Numeric sensor values not independently verified or decoded in this stage.

## Reproducibility
New Python audit_recan_truck_archive.py implements bounded gzip/tar/CSV audit for local copies, counts diagnostic candidates, request PGNs, DM shape and TP source/destination groups, without exporting payloads. Run from mini-diagnostic/tools: python3 audit_recan_truck_archive.py /path/to/raw.tar.gz . The actual six-archive results above were obtained by a separate in-memory JS audit; new Python implementation and four synthetic test methods await CI. Width convention is a candidate; no automatic conversion to live ECU data. Need compare BAM assembly and known read-only reference operation on actual supported adapter; no host command sequence obtained. No live TX or new DTC database changes.
