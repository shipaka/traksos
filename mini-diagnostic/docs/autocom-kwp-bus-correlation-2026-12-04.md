# Autocom — KWP bus correlation and OEM information access — 04.12.2026

Continuation of PR 473; Autocom-specific work. No new DTC entries, live vehicle commands, APK integration or main changes.

## Nonzero DTC evidence

Search terms included Autocom CDP+/DS150E *88/*608 DTC replies, KWP service 18/58, alternative drivers. No independently verified nonzero Autocom truck/trailer reply was located. Prior public Mitsubishi ASX experiment still supplies only a zero-count candidate; no new native VCI capture obtained.

- https://files.s4wiki.com/docs/ISO-14230-3.pdf pp.55–56 (1996 public draft; visually verified PDF indices 54–55): service 0x18/0x58, count followed by DTC/status records when nonzero. Status parameter length and layout are vehicle-manufacturer specific. Request grouping is manufacturer-specific too. Do not equate group-filtered zero with complete ECU/vehicle health. No fixed DTC/status split inferred.
- https://www.iteh.asia/catalog/standards/iso/20c9a21d-a095-41d7-81fa-423494aa28e7/iso-14230-3-1999 confirms service identifiers in published standard.
- https://github.com/rnd-ash/OpenVehicleDiag/blob/main/app_rust/src/commapi/protocols/kwp2000/mod.rs and https://github.com/OpenGK-org/gds4all/blob/main/connection.py: search-indexed independent KWP implementations, not CDP+ drivers or truck profile evidence. No code copied. https://nefariousmotorsports.com/forum/index.php?topic=8652.0%3Bwap2 and https://www.reddit.com/r/CarHacking/comments/1814pab contain reported generic KWP examples with 3-byte records; secondary evidence only, not imported as a CDP+ fixture.
- An indexed DaimlerChrysler 2002 KWP requirements document is marked confidential; excluded from implementation sources. Rely on public standards and authorized OEM documentation.

## New OEM information acquisition route

https://eur-lex.europa.eu/eli/reg/2018/858 and https://eur-lex.europa.eu/eli/reg/2018/858/oj/eng — Article 61 (including paragraph 7) and Annex X govern access to relevant vehicle OBD/RMI information for diagnostic tool manufacturers within applicable scope. Scope, eligibility, market, fees, licensing, redistribution and security restrictions must be checked before use. This is not a guarantee of free access, CDP+ firmware documentation, older ECU coverage or automatic eligibility for this project.

- https://www.scania.com/group/en/home/products-and-services/services/rmi/scania-rmi-portal.html — explicitly offers Specific RMI for diagnostic tool manufacturers; separate TIS account/products. 
- https://rmi.daf.com/en/standard-navigation/request-contact-for-specific-rmi/test-equipment — manufacturer-specific request route for diagnostic equipment, explicitly Euro 6. 
- https://public.man.eu/portal/asp/en/quicknav/mn_asp/standard_navigation — special RMI category 10.2 for diagnostic tool/test device manufacturers.
- https://alltrucks.com/en/magazine/contribution/oem-system-access/ — overview of independent commercial-vehicle RMI/ODX access, secondary orientation only.

When authorized, request read-only service definitions, supported addressing/transport, DTC format/status semantics, exact ECU hardware/software/vehicle applicability, documented test fixtures and license terms for app integration. OEM ECU-layer data can complement Autocom transport research but cannot establish proprietary VCI command syntax. No outreach sent, no account created, no purchase or protected data access. Prefer OEM-supported routes and comply with restrictions.

## Actual implementation and verification

tools/autocom_kwp_bus_comparison.py is a pure offline function. Given one independently associated Autocom ASCII TX/RX pair and already extracted independent KWP application request/response PDUs, compares complete request bytes and decimal response bytes. No framing/clock/identity/authenticity inference. Distinguishes mismatch, negative/pending candidate, zero with extra bytes, count without records and nonzero candidate. For nonzero matching data, reports record bytes and an equal-width candidate only if the total divides evenly and width >=2. It never assumes the DTC/status split, converts to P/SPN/FMI codes, or declares actual read/no-fault results. Exact matches may still be coincidental or misassociated. No raw payload exported by result.

Six synthetic unit tests executed locally with Python unittest: all six passed. Local copies verified to match GitHub blobs exactly: implementation 0adb7bd9e8e25db8f7fcd6d249a1453705f15b29, tests 5c1ae4150d82c3a9034d3db6e57780565fa60da2. This is not full repository CI, physical hardware validation, real capture decoding or a working driver.

At start PR 473 head 19c08911d57caeb295356f57ce04a78c3d3d8f57, 49 commits, mergeable=false. No merge or conflict resolution attempted. Next: matched read-only reference operation on isolated known ECU with independently recorded application PDUs and actual nonzero/zero reference report. Do not clear DTC to fabricate a zero example. No automatic replay, vehicle-side commands, or active route changes.
