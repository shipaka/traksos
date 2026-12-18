# Autocom source catalog cross-check — 2026-12-18

Related: #432, #447, #1204. Research / offline evidence only.

## Purpose

Compare operator-provided catalog candidate exports, resource indexes and archive inventories without converting catalog keys into vehicle addresses. This tool neither embeds the vendor catalog nor performs any device I/O; no source files, images, protocol rows or captured bytes are checked in.

Run from repository root with locally held inputs:

    python mini-diagnostic/tools/autocom_catalog_crosscheck.py --catalog LOCAL_CANDIDATES.csv --system-id-text A8 --system-id-text A4 --system-id-text BA --resource-index LOCAL_MAPPING.txt --help-zip LOCAL_HELP.zip --plugs-zip LOCAL_PLUGS.acz

Tests:

    cd mini-diagnostic/tools
    python -m unittest -v test_autocom_catalog_crosscheck

The input schema is the semicolon-delimited candidate export: source_record_id, brand_code, system_id_text, sim_index, protocol_name, init_pattern_observed, evidence_status, live_use. All rows must be catalog-only / not verified. Identifiers remain literal strings, not parsed CAN addresses or numbers. The profile comparison key is the exact tuple of system ID text, simulation index, protocol name and observed initialization pattern. Duplicate source records are rejected; duplicate profile tuples are counted separately from unique profiles. Equal sets do not establish equivalent vehicle models or a verified physical route.

Mapping entries have two or three columns separated by equals signs. The numeric columns retain their syntactic meaning only; the third column has not been identified as a transport or protocol. Matching a name to an HTML stem uses exact case-folding; duplicate resource names and distinct mapping IDs are reported separately. Archives are inspected by member names, never extracted. The optional protocol-name comparison is an exact-name count, not a foreign-key join. Output contains only aggregate statistics, not source protocol rows. Keep results local unless approved for sharing.

## Results from local operator sources

- 1,102 candidate records, 11 catalog brand codes, 235 distinct literal system ID values and 627 unique case-folded protocol names.
- Nine nonempty profile-set intersections. One pair of codes shares complete sets of 85 distinct tuples; another pair shares 121 of 185 and 136 distinct tuples. This is evidence of catalog-profile reuse, not a universal address chart.
- Literal A8 appears once in an unrelated door-module catalog context; A4 appears three times in a bus chassis context. BA and 02 are absent from this candidate export. These values cannot serve as a universal address table; the Actros captured KWP targets must remain session/profile-specific.
- Complete help archive: 4,756 members (4,753 HTML, 3 PDF). Of 4,706 resource index rows, 4,704 correspond to a unique archive member, representing 4,702 distinct matched names. Two rows have no match, two names have conflicting mappings, and 51 HTML files lack mappings.
- No exact case-folded name matches between 627 protocol names and resource index names. A foreign key linking those resources to protocols remains unestablished.
- Complete plug archive: 4,723 members (4,722 ACB, one ACX). Member names provide evidence of model resource coverage only, not wiring or relay positions.
- ZIP CRC checks performed on the complete plug, help and blink archives; no member CRC errors. The three newly inspected SDF files yielded no direct ASCII/UTF-16LE matches for selected catalog terms. That is not proof of absent tables; their schema/content remains unresolved.

## Integration boundary and next acceptance

Keep three namespaces distinct: software catalog identity, VCI transport/physical route, and ECU diagnostic address. A source-catalog match is an input to candidate research, never an authorization to transmit. In the runtime registry, only an independent vehicle-specific session with matching response and known bus/route can establish ECU reachability. Existing captured Actros response parsing remains independent of this offline utility.

For each new field session record vehicle generation, selected system, ignition state, adapter identity and successful reply; correlate explicit wire address with protocol and route separately. Read-only acceptance precedes any destructive service. Do not select a different manufacturer's active diagnostic profile on a truck merely to discover responses. An authorized database schema export may later establish model/resource/profile foreign keys. Do not infer missing joins from strings or bypass protection.

Local tests: 16 synthetic tests plus real-source aggregate assertions; CI and field tests are separate. No confirmed new vehicle routes, live commands, APK or hardware acceptance are provided by this change.
