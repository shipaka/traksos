# Autocom — firmware metadata shapes and self-test observations — 04.12.2026

Separate follow-up branch based on PR 473 head 7780f58e709c4b6dd3a8aac93b3c949610d1f916. Do not alter the head currently undergoing CI for authorized merge.

## Evidence and correction

- https://autocom.se/en/manual/software and https://autocom.se/en/manual/installation document official hardware search/test, USB/Bluetooth and vendor-managed firmware update. Test and reported version do not prove all vehicle interfaces.
- https://github.com/smooker/obd/blob/main/ANALYSE.md (April 6 and 14, 2026 sections) reports old CDP firmware_version_vci=1621 and VCI+ firmware_version_vci_plus=1622, with different reported MCU architectures. Old CDP MCU attribution is tentative. This is independent reverse-engineering evidence, not manufacturer confirmation or a firmware compatibility matrix. No binary or firmware copied.
- Crucial correction: the source's serial/firmware replies are star-prefixed without a status flag, NOT completely unprefixed ASCII: *1622 and star-prefixed serial digits. HOWTO.md reports *1 1622 and *1 followed by serial digits. Both extractors already preserve them. Do not loosen framing to accept arbitrary non-star numerics. https://github.com/smooker/obd/blob/main/HOWTO.md .
- The same ANALYSE document lists self-test A–F OK strings and FAIL strings for A/B/C/F in firmware string analysis. Function meanings, hardware effects, actual self-test traffic and support across firmware are unverified. No commands issued or recommended for execution.
- https://auto-scan-tool.com/product/latest-wow-autocom-delphi-firmware/ mentions firmware 1430, 1622, 3200 and 3201 in commercial descriptions. https://docs.xn--80aajcuv3afm.xn--p1ai/installation/multibrand/autocom-delphi-wow/autocom-delphi-2020/ makes seller-specific hardware revision recommendations. Not authoritative evidence of capabilities or safe updates. No download or update performed.
- Existing Android AutocomMetadata uses a deliberately stricter parser; AutocomBenchCapture supports both observed star-prefixed formats in offline review. No live parser or firmware behavior changes.

## Implementation and local verification

tools/autocom_metadata_shapes.py audits pre-associated CR-stripped pairs, distinguishes flagged vs unflagged numeric values, excludes ambiguous known standalone numeric response tokens, counts conflicting repeated identity observations, keeps varying supply readings separate, checks exact matching self-test strings without assigning meanings. Outputs counts, missing fields and flags only. Caller association is not authenticated. No device I/O, automatic profile selection, firmware verification, relay mapping, or raw export. Seven synthetic unittest cases executed locally: seven passed. Local git blob hashes: 935745cd17b0cd4a17d8d5f4dbd4ad615fdda4ec and 0775d454ffcb4e15fade23d11aefbe98d0065857. Full CI and physical tests not run for follow-up.

## Remaining

Need actual authorized reference recordings per firmware/hardware revision; independent verification of self-test meaning and physical route before treating any string as a capability. No new truck/trailer commands or DTC entries established. PR 473 observed mergeable with bench-firmware, demo and reference-export successful and test/screenshots in progress; keep head fixed.
