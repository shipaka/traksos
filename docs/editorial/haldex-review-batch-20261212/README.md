# Haldex: пакет редакционной приёмки

Связано с #432 и #1204. [Взятие пачки](https://github.com/shipaka/traksos/issues/1204#issuecomment-7659716901).

Пакет собирает **десять** самостоятельных материалов. Он не содержит импорта, изменений APK или утверждения применимости к конкретному VIN. Это черновик для проверки редактором; спорные поля остаются в исходных секциях HOLD.

| PR | Материал | Исходный HEAD |
|---|---|---|
| #1253 | [не смешивать три экранных справочника Haldex](../../TECHBASE_HALDEX_LEGACY_DISPLAY_SCOPE_20261212.md) | `cefb068d3e61fab79c0d0056bfe8ef9646c34560` |
| #1312 | [не путать клапаны Haldex ILAS и их порты](../../editorial/haldex-ilas-identity-20261212/README.md) | `7a5fe42c73f1fb81638d89a0b536a481e023b0be` |
| #1316 | [35 европейских артикулов Haldex ILAS I и III](../../editorial/haldex-ilas-eu-pneumatic-20261212/README.md) | `4adc60297aa3a1336e95acf2eaad8e79fdcf7a8c` |
| #1319 | [18 исполнений Haldex COLAS+ и маркировки портов](../../editorial/haldex-colas-plus-identification-20261212/README.md) | `a486bf5970316e7d4b8a1191c83415fa4aa53109` |
| #1322 | [59 клапанов уровня Haldex без подмены исполнений](../../editorial/haldex-levelling-valves-20261212/README.md) | `ad72c398bc262d1602065dbdfbcc479580026201` |
| #1330 | [46 номеров Haldex COLAS и отдельный архив](../../editorial/haldex-colas-legacy-20261212/README.md) | `0d7dabb19c252a0f84e4085eeedab968259ba451` |
| #1333 | [развести Haldex TrCM+, TEM и TEM+ по 25 номерам](../../editorial/haldex-trcm-tem-identity-20261212/README.md) | `94c1d4df908e9897c2da9f8e60488365fdbe9931` |
| #1336 | [отделить базовые Haldex Park & Shunt от REV и сборок](../../editorial/haldex-park-shunt-rev-20261212/README.md) | `58f52fb189de35846b8cf06265b3009ef243a466` |
| #1338 | [48 номеров Haldex PPV, QRV и обратных клапанов](../../editorial/haldex-ppv-qrv-dcv-20261212/README.md) | `a2352c839cb998a27ad436f0fbc4f31ba9eab6d5` |
| #1342 | [31 номер Haldex LSV и обычных релейных клапанов](../../editorial/haldex-lsv-relay-20261212/README.md) | `625d4e746e461510dd77e1f66549be2ac80fbc86` |

Из корня репозитория: `node docs/editorial/haldex-review-batch-20261212/verify.mjs`. Скрипт проверяет точные Git-хэши 39 материалов и запускает десять исходных проверок. Зелёная проверка не заменяет модерацию, подтверждение документов производителя или пригодность для ремонта.
