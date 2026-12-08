# SHACMAN / Weichai R26 — engine evidence and diagnostic namespaces

Refs #394/#432; base e0451d94b2866a569f25322a8bf79d7896fd1479. Independent research following merged #595 and pending #694; existing WP10 and WP12 E40 runtime references unchanged.

[Research JSON](research-data/shacman-weichai-engine-r26-2026-12-07.json): 22 DFC/flash/P-code triples, 4 sync P-code observations, 38 scoped numeric reference records, 4 part-number pointers, 8 original workshop guidance groups, 7 source entries. Distinct tuples in this source are not new globally unique verified DTCs. All publish=false; DFC text normalization from line-wrapped mirror must be verified against original. No sensor resistance or wiring values extrapolated.

## Evidence

- [Weichai 1001360669](https://www.scribd.com/document/689018216/Engine-Weichai-SKT-1-1-Doc), WP12/WP13 four-valve China IV/V/Euro V road diesel: HTML text only. Source includes pressure regulation, metering actuator, engine synchronization and service values. Original page images and exact ECU applicability unresolved. Rights unresolved; no reproduction of manual illustrations or detailed procedures. Retain DFC and flash code as separate identifiers; e.g. P0251 describes multiple distinct conditions, not always an electrical fault.
- [WP10 four-valve manual](https://www.manualslib.com/manual/3164885/Weichai-Wp10-Series.html?page=38) and [older WP13 manual](https://www.manualslib.com/manual/2236042/Weichai-Wp13-Series.html?page=30): HTML pages distinguish target rail pressure from measured rail pressure. Do not equate the target with a universal starting minimum. No unplug-and-start, bypass or forced actuation procedures adopted.
- [Weichai WP13H manufacturer catalogue](https://m.weichaipower.com/product_business/powertrain/engine/truck/202111/t20211105_77770.html) and [WP13H/T/Q catalogue](https://www.weichaipower.com/product_business/powertrain/engine/truck/truck_tractors/202401/t20240102_99795.html): indexed catalogue data, China VI only; second direct page unavailable. Older WP13 and WP13H differ in displacement and architecture. No shared automatic pin mapping or thresholds.
- [SHACMAN Russian manual](https://shacman.ru/upload/iblock/16c/gstjuq5ir5rnv9f2bpqidpmpzj8ruxmb.pdf): PDF images at indices 299,442,443,523,525 checked. Page 299 identifies WP13H engine plate; p.523 names WP13 Euro V ratings. Pages 442 and 525 specify distinct oil filling references. Parts list on p.443 is section-specific.
- [Weichai regional service portal](https://weichai.com.vn/en/maintenance-support): source pointer to truck manuals, no direct accessible manual links for WP10H/WP13H identified.

## Critical distinctions

Older WP13 12.54 L vs WP13H 12.9 L; do not identify a vehicle by marketing label. WP13 oil capacities of 25–28, 35–41 and 23 L are incompatible as a global specification; require exact manual, vehicle, sump, and dipstick. Existing WP12 E40 idle oil minimum is not replaced by a range from another manual. A04/A05 meter references remain on hold; full connector identity and safe OEM test procedure are required. No derived universal pressure trigger, live command, automatic repair, ECU programming or software calibration.

Readback structurally validates source/locator, unique keys, numerical interval order, guidance grouping and nonpublication flags. No source rights clearance, physical testing, production import, CI success or app deployment claimed.
