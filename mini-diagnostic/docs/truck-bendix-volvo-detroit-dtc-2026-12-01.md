# Truck exact reference batch: Bendix EC-80, Volvo/Mack, Detroit

2026-12-01. Added 132 family-qualified exact SPN/FMI keys, including 125 Bendix, 5 Volvo/Mack and 2 Detroit; existing 162 keys retained in stacked branch.

## Sources visually reviewed
- [Bendix SD-13-4983 US 000](https://n0c357rmy1njbuit2friqwu.blob.core.windows.net/documents/kOQV8oi2I0EBhB_SD-13-4983_1_US_000.pdf), pages 40–43. Duplicate pairs grouped into one result with all listed blink-code alternatives. Blink codes are displayed as aliases, not separate searchable keys. For 639/2 the document repeats 11-15 inconsistently; no unique message asserted. Additional axle right SPN 794 FMI 14 is retained exactly (not FMI 9); no 793/794 FMI 13 added. No automatic transfer to ESP or trailers.
- [Volvo/Mack K86900043](https://static.nhtsa.gov/odi/tsbs/2018/MC-10148618-9999.pdf), p.1. Five exact pairs with P-code references. P04D9 has no SPN/FMI in the table, so excluded from this lookup. NA-only scope, not European FH/FM.
- [Detroit 13 TS-8](https://static.nhtsa.gov/odi/tsbs/2013/MC-10141009-9999.pdf), p.1. Two GHG14 pedal-related codes. Descriptions not proof of component failure.

Manual reference only; no active ECU requests, clear codes, changes to hardware or screen layout. CI required; no physical compatibility claim. Stacked on PR #390 to avoid parallel conflicts in the same catalog; merge order is #390 then this PR, only after CI.

Potential next source: Eaton Fuller Advantage TRTS0980, July 2024-A (separate family, no automatic copy): https://productinfo.serviceranger4.com/books/TRTS0980/lang/en-us/section/TS4080FaultIsolation . Cummins QuickServe may require authorized access and terms review: https://quickserve.cummins.com/ .
