# Hino Russian-market chassis evidence audit — 2026-12-07

Parent #394 / #273; master #432. Base 1be43d8b522fb0683e889c0bfbd2a2ca69c51bc9.
Research only: 31 distinct full chassis labels in seven distributor specification groups. This is an evidence inventory, NOT 31 newly imported vehicles or an assertion of physical diagnostic support. Existing JapaneseDensoReferenceR2, FusoEngineReference and IsuzuNReference remain untouched. Compare against canonical catalog and all pending PRs before import. No inferred year intervals, ECU firmware, connector or DTC applicability. No images, manuals or copyright text redistributed; source links only. Review rights before bulk publication.

## Exact Russian-market chassis evidence
Each group uses the linked Russian distributor HTML specification. Values: wheelbase in mm, nominal gross mass in tonnes. MT/AT = manual/automatic; leaf/air = rear suspension. A dash or omitted field is unknown, not absent. Catalog date is not a VIN production range.

### Hino 300 XZU6 — 3.5 t, 4x2
Source: https://www.hmr.ru/seriya-300/polnaya-massa-3-5-t-shassi-xzu/

| Full chassis label | Wheelbase mm | Explicit variant evidence |
|---|---:|---|
| XZU600L-WKMGSW3 | 2525 | MT |
| XZU640L-WKMGSW3 | 2825 | MT |
| XZU650L-WKMGSW3 | 3375 | MT |
| XZU640L-WKTGSW3 | 2825 | AT |
| XZU650L-WKTGSW3 | 3375 | AT |

### Hino 300 XZU7 — 8 t, 4x2
Source: https://www.hmr.ru/seriya-300/polnaya-massa-8-t-shassi-xzu/

| Full chassis label | Wheelbase mm | Explicit variant evidence |
|---|---:|---|
| XZU710L-WKFTTW3 | 3430 | MT; 1 row |
| XZU720L-WKFTTW3 | 3870 | MT; 1 row |
| XZU720L-ZKFTTW3 | 3870 | MT; 2 rows |
| XZU730L-WKFTTW3 | 4200 | MT; 1 row |
| XZU720L-WKTSSW3 | 3870 | AT |
| XZU730L-WKTSSW3 | 4200 | AT |

### Hino 500 GD — 12 t, 4x2
Source: https://www.hmr.ru/seriya-500/polnaya-massa-12-0-t-shassi-gd/

| Full chassis label | Wheelbase mm | Explicit variant evidence |
|---|---:|---|
| GD8JJUA-QHR | 4250 | leaf |
| GD8JLUA-QHR | 4850 | leaf |
| GD8JMUA-QHR | 5150 | leaf |
| GD8JLUG-QHR | 4850 | air |
| GD8JMUG-QHR | 5150 | air |

### Hino 500 GH — 18 t, 4x2
Source: https://www.hmr.ru/seriya-500/polnaya-massa-18-0-t-shassi-gh/

| Full chassis label | Wheelbase mm | Explicit variant evidence |
|---|---:|---|
| GH8JJ7A-XHR | 4330 | M009DD; leaf |
| GH8JP7A-XHR | 5530 | M009DD; leaf |
| GH8JS7A-XHR | 6130 | M009DD; leaf |
| GH8JJ7G-XHR | 4350 | M009DD; air |
| GH8JP7G-XHR | 5550 | M009DD; air |
| GH8JS7G-XHR | 6150 | M009DD; air |
| GH8JP7G-SHR | 5550 | ZF 9S1110; air |
| GH8JS7G-SHR | 6150 | ZF 9S1110; air |

### Hino 500 FM — 26 t, 6x4
Source: https://www.hmr.ru/seriya-500/polnaya-massa-26-0-t-shassi-fm/

| Full chassis label | Wheelbase mm | Explicit variant evidence |
|---|---:|---|
| FM1AL7D-SHR | 3480+1355 | leaf |
| FM1AN7A-SHR | 3930+1355 | leaf |
| FM1AR7A-SHR | 4530+1355 | leaf |

### Hino 700 FS chassis — 30.7 t, 6x4
Source: https://www.hmr.ru/seriya-700/polnaya-massa-30-7-t-shassi-fs/

| Full chassis label | Wheelbase mm | Explicit variant evidence |
|---|---:|---|
| FS1EUUA-QPR | 5350+1310 | general chassis |
| FS1EUUA-RPR | 5350+1310 | general chassis |

### Hino 700 FS tipper — 30.7 t, 6x4
Source: https://www.hmr.ru/seriya-700/polnaya-massa-30-7-t-samosval-fs/

| Full chassis label | Wheelbase mm | Explicit variant evidence |
|---|---:|---|
| FS1ELUD-QPR | 3665+1310 | tipper chassis |
| FS1ELUD-RPR | 3665+1310 | tipper chassis |

## System selection and conflicts to resolve
- XZU6 / XZU7 2020 distributor pages identify N04C family, ABS/VSC, and manual/automatic variants; Easy Start is specified for manual versions. Do not equate automatic with automated manual or treat a manual gearbox as proof of a separate TCM. Need ECU labels, Denso part numbers, exact engine suffix and automatic gearbox identity before DTC association.
- GD: exact rear suspension split above. Air suspension is not proof of an electronically controlled ECAS ECU. Need module label and suspension documentation.
- GH: XHR and SHR cannot be collapsed. The distributor lists M009DD and ZF 9S1110 respectively; the brochure describes different engine ratings. Source: https://www.hino.ru/upload/series/hino-500/HINO_500_GH_air_2.pdf (indexed p.2, J08E-WA 195 kW / 260 hp, 794 Nm); https://hino.leoncomtrans.ru/data/uploads/pdf500/hino500-GH_FM.pdf (indexed pp.4,18, J08E-WA 206 kW / 280 hp, 883 Nm; Denso common rail, SCR). PDF screenshots inaccessible; ratings are text-extraction candidates only and must be visually checked before import. Do not assign engine rating merely by suffix.
- FM: distributor identifies A09C family, pneumatic brakes, M009 OD. Dealer brochure text identifies A09C-UR 257 kW / 350 hp, 1422 Nm; pending PDF visual verification. ABS does not prove a specific WABCO/Knorr controller or EBS. Need ABS ECU label, wheel configuration and brake wiring reference.
- FS: distributor identifies E13C, 7/16-speed gearbox alternatives and ABS/VSC on general-purpose chassis; do not infer exact gearbox by QPR/RPR or VSC on tipper. 6x4 in both exact distributor tables. Other dealer stock mentions Hino 700 J08E-YH 4x2/6x2: https://dakar-auto.ru/xarakteristiki-shassi/hino/ (lines 1032–1082); separate market variants, not canonical FS E13C. Older SS family appears at https://www.hino-sakhalin.ru/ but full suffix and ECU scope unresolved.
- Older 300 Euro 5 brochure: https://www.24hino.ru/wp-content/uploads/2020/05/hino_300.pdf (indexed p.8, N04C-US/UT, M550/MZZ6F, Denso, EGR/DPF, hydraulic disc brakes; seven older full suffixes). Visual screenshot inaccessible; retain as source lead, not a second approved model list. Distinguish older 7.5 t from distributor 8 t.
- Existing Denso R2 (143 candidate DTCs) includes NA Hino J05D/J08E 2004/2007/2010 and Isuzu 4HK1. It is not a universal Russian N04C/J08E/A09C/E13C table. No new DTC added in this audit.

## Diagnostic/repair acceptance queue (not verified instructions)
| System | Evidence required before publishing repair card |
|---|---|
| Engine ECM | Engine suffix, ECU part number/software, DTC format, OEM test conditions |
| Common rail | Actual vs requested rail pressure, units, temperature/rpm conditions and sensor revision; never loosen high-pressure lines |
| CKP/CMP | Sensor technology, wiring, OEM waveform and measurement conditions; no assumed resistance or 5 V |
| EGR/DPF | Installed emission package, sensors and hoses, differential pressure conditions, soot calculation method; no forced regeneration recommendation without OEM prerequisites |
| SCR | Confirm equipment and controller, DEF/NOx sensors, OEM test limits and market variant |
| ABS/VSC | ECU maker/number, axle and sensor configuration; stationary inspection and manufacturer service procedure; no actuator commands |
| Suspension | Identify pneumatic versus electronic control, valve/controller, pressure and height specs; no actuation |
| Transmission | Exact manual/AT model, TCM only if equipped; code table and OEM wiring |
| Instrument/Body | Module label, supply voltage per schematic, network topology and connector |
| DLC | Actual connector photo/pinout and voltage for this chassis; no assumed universal 16-pin assignment or Autocom TX route |

## Import gate
31 unique literal IDs, 7 groups, 7 primary HTML sources. Validate against existing catalog labels by normalized full code, not marketing series. Store market, source URL, exact variant and evidence status; do not count chassis configurations as DTCs. Source authority does not prove reuse permission. New repair limits, exact pinouts, DTC definitions, runtime import, APK and hardware communication remain unverified. No code change or device acceptance in this research packet.
