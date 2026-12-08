# Mercedes W30 — central reconciliation

Pinned source: main 3d7235c6458f02d4d45098448ef9bc3834775691 and seven DCMD additions from #731 at 5409568ee3a6455e208e75b46223fc735f1ef4bc. This is a candidate transfer of existing Android reference descriptions, not an external source audit, approval, or production import.

| Pack | Rows |
|---|---:|
| W27 existing | 2496 |
| W29 existing | 1616 |
| W30 legacy delta (MR, FR, BS, NR, Atego 2) | 390 |
| W30 GS | 108 |
| W30 PLD SKN 1996 | 115 |
| W30 legacy and WIS PSM | 261 |
| W30 secondary MP4 | 77 |
| Total expected scoped DTC keys | 5063 |

The 24 non-stored GS II learning messages remain in the separate Android reference family and are not represented as stored DTCs. PLD identifiers preserve all three groups, including leading zeroes, and use OEM protocol as a source-specific display namespace, not a confirmed wire protocol. All rows retain candidate evidence; no new vehicle errors were discovered.

## Parallel work reconciliation
#733 e3ba9e79a098c740929f4812c980e2b3bd355a16 six W28 packs compared against #728 W29 at 9da035f56897f3f439f12d9f20e94e7ec3003110: aux 331, cab 478, EAPU 164, MCM 357, remaining 55, safety 174 = 1559/1559 keys present with identical description and source URL. Locator metadata may differ. Do not retain both overlapping intake packages merely to inflate counts. Preserve and independently integrate #733 unique Atego wiring reference, repair dispatch changes and tests after CI; do not close #733 or discard source evidence prematurely. W29 has 7 additional cab, 48 MCM and 2 ACM rows relative to the overlapping W28 set.

Readback of five W30 packs passed count, format, provenance presence, duplicate and earlier legacy-pack intersection checks. New test exercises all 18 packs and asserts 5063 keys across 55 scopes; not locally executed. Fresh exact-head CI and rights review required. No runtime changes, live transmission, canonical publication, APK, main or production edit.
