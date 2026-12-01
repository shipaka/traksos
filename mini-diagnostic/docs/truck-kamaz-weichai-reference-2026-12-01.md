# Engine DTC expansion — KAMAZ EDC7 and Weichai

2026-12-01; stacked on #392. 109 KAMAZ Euro III EDC7UC31 blink keys from [manual copy, table 1.4.8-1](https://zinref.ru/avtomobili/000_Kiiiaa-2026-02-04600_raznie_18/999-00-86_DVIGATELI_KAMAZ_EVRO_3_2022-1/005.htm); shared blink keys get grouped descriptions (not unique SPN). Excluded test activity 5-2-1/2/3 and 5-3-5. Corrected descriptions 3-1-2 and 2-2-3 to reflect ambiguity. No transfer to K5 or YaMZ.

42 EDC17 and 27 WISE15C compound keys from [Createk secondary reference](https://createk-center.ru/skhemy/shacman/kody-dvigatel-weichai), WP10/12/13 Euro IV/V. Independent short labels; ambiguous or changing source descriptions deferred; do not assume interchangeability between engines. Source requires OEM confirmation and distribution rights review; no repair procedures copied. Preserves complete key and original FMI; no automatic conversion from a blink code to a single P-code.

Additional source discovered: [YaMZ 5340.3902250 IS 22.03.2019](https://din76.ru/upload/medialibrary/89d/5340.3902250_is_22.03.2019.pdf), tables B1/B2 for EDC7 without/with OBD. PDF screenshot service rejected 11 MB document; no YaMZ rows added in this batch pending visual review and scope confirmation. Further priority: source-specific lookup by partial codes with ambiguity handling; no fabricated key expansion.

178 new keys, bulletin inventory 376, vendor pair inventory unchanged 416. Distinct inventories, not tested vehicle counts. Regression tests authored, CI pending. No firmware, layout, vehicle commands, clear or merge.
