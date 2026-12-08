# Mercedes wave 2 — source review and model scoping

Added 86 literal keys: {"MB_LEGACY_NR":36,"MB_MP4_MCM":3,"MB_MP4_ACM":17,"MB_MP4_EBS":2,"MB_MP4_CGW":1,"MB_MP4_CLCS":1,"MB_LEGACY_PSM":11,"MB_LEGACY_FR":5,"MB_LEGACY_BS":4,"MB_LEGACY_MR":6}. All secondary mappings are candidate references; no live diagnostic compatibility. Six-digit display strings are never converted to SPN/FMI or UDS raw bytes. Corrected FR, PSM and BS source links and added explicit generation candidates for legacy and MP4. MP5, Arocs and Atego 3 remain outside MP4 code applicability without further evidence.

## OEM wiring evidence queue (not released as pinouts)

Mercedes-Benz Body/Equipment Mounting Directives, 01.12.2012, section 6.16 pp. 148–157 and section 6.17 pp. 168–170; source https://bb-portal.mercedes-benz-trucks.com/en/DE/a-strong-partnership . Searchable text identifies X83/3 and X7/X12 auxiliary interface information; original page image could not be retrieved. Must confirm connector identity, orientation, equipment and current manual before use. This is not a sensor pinout. No unverified values are exported as repair norms.

For modern chassis use OEM Bodybuilder directives Book I 26.11.2014, BM 963x/964x/967x/956x; Book III AeJ2020-1a. Source portal above. Body CAN changes for production from 12/2025: https://bb-portal.mercedes-benz-trucks.com/en/GLOBAL/collection/news/alle/2025-12-01-erweiterung-aufbau-can-kommunikation-auf-standard-sae-j1939 . Do not infer bus protocols or diagnostic route solely from year.

## Remaining
CPC/TCM modern tables, actual ECU hardware numbers, electrical measurements, connector images, original diagrams and VIN-specific applicability. Previous wave secondary entries require row-by-row review before publication; Android CI not yet verified.
