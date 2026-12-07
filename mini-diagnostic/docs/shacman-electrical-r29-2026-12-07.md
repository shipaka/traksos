# SHACMAN R29 — electrical panel reference research

Refs #394/#432. Base e0451d94b2866a569f25322a8bf79d7896fd1479. [Machine-readable evidence](research-data/shacman-electrical-r29-2026-12-07.json). 146 selected source/panel/element records: 129 fuse entries, 17 relay entries; 46 rows with terminal references, 4 panel location references, 12 explicit caveats. Counts are research records, not guaranteed VIN fitment, verified measurements or new DTCs.

## Sources and scopes

- [X6000 maintenance training](https://www.shacmantruks.com/wp-content/uploads/2025/06/Shacman-X6000-electrical-system.pdf), PDF indices 1–3 visually reviewed. 66 entries. Cab central panel, external panel, engine box kept separate. Three physical box locations.
- [X5000 chassis box training](https://www.shacmantruks.com/wp-content/uploads/2025/06/Shacman-X5000-chassis-central-electrical-box.pdf), PDF indices 1–3 visually reviewed. 34 entries. Exact hardware build unknown, diesel/gas/electric optional loads not evidence of installed equipment. Terminal references belong to the distribution box, not component-side connectors.
- [F3000 WPE40](https://patlas.net/stati/predohraniteli-i-rele-shacman-f3000), drawing DZ95189770600 as interpreted by secondary source, 11 entries. Original drawing not directly verified.
- [X3000 CBCU](https://patlas.net/stati/predohraniteli-i-rele-shacman-x3000), drawing DZ97189770600 as interpreted by secondary source, 19 entries. Original drawing not independently verified.
- [X3000 BCM](https://patlas.net/stati/predohraniteli-i-rele-shacman-x3000-bcm), 16 entries from an unnumbered drawing as interpreted by secondary source. Model attribution uncertain; L3000 possibility explicitly unresolved.

## Conflicts and safety

F119 denotes headlamp feed in F3000 WPE40 and CBCU feed in X3000 CBCU. The same label cannot select a fuse globally. X3000 BCM positions must not be interpreted as CBCU positions. X5000 F5 and F14 have conflicting ratings on the nameplate and terminal list; ratingA is null. K3 and K6–K9 have conflicting role labels; do not choose a relay automatically. X3000 BCM position 57 has inconsistent loads and ratings. F3000 position 41 is ambiguous. All rows require installed panel and exact schematic matching; unknown numeric ratings remain null. Relay amperage is a listed rating, not coil resistance or measured current.

No original source artwork or extended source prose reproduced. Rights review, exact configuration, OEM wiring verification and whole-corpus deduplication remain necessary. Do not bridge, bypass, substitute higher-rated fuses or energize circuits on the basis of these records. All records publish=false, automaticSelection=false, measurementAuthorized=false. No runtime edits or actual vehicle tests. Structural readback validates unique keys, source links, rating types and conservative flags. CI required before merge.
