# WABCO: пакет редакционной приёмки

Связано с #432 и #1204. Содержит 12 исходных черновиков, 49 файлов без изменения содержимого и два файла общей приёмки. Семейства, редакции, карточки HOLD и исходные ограничения остаются раздельными. Проверки структуры не означают проверку на автомобиле или разрешение публиковать сведения; здесь нет импорта и нет изменений APK.

| PR | Материал | Исходный HEAD |
|---|---|---|
| #1288 | [129 связей WABCO mBSP по ESC и памяти блока](../../editorial/wabco-mbsp-mm1719-2020-20261212/ESC-MEMORY.md) | `9513c2d51278a62f2d67f05ff9695c569d403702` |
| #1284 | [98 пар колесных каналов, масс и клапанов WABCO mBSP](../../editorial/wabco-mbsp-mm1719-2020-20261212/WHEEL-CHANNELS.md) | `edc61611e292a19c7d8b3e16a9da64efe8177c69` |
| #1281 | [101 пара WABCO mBSP для сигналов и динамики ESC](../../editorial/wabco-mbsp-mm1719-2020-20261212/SIGNALS-ESC.md) | `dafaab69b2b42a6eda40b4c903bb0a1426975255` |
| #1278 | [122 пары WABCO mBSP, отдельно от sBSP и iABS](../../editorial/wabco-mbsp-mm1719-2020-20261212/README.md) | `d04933126e0a86d9027edabca4d6267002055a3b` |
| #1266 | [датчики и колодки WABCO ECAS прицепа](../../editorial/wabco-ecas-trailer-20261212/README.md) | `64da55e0007f3fdcc4fd3f3c2ca73a4373615b5f` |
| #1164 | [100 границ поиска ABS E-Version и mBSP](../../editorial/wabco-e-mbsp-code-separation/README.md) | `8bce0928a02c6bd081486d355114e97887159b22` |
| #1152 | [WABCO ABS E-Version: редакционный указатель PDF 108–121](../../editorial/wabco-abs-e-relay-esc-datalink/README.md) | `00ba85f69747c25f158c6db3094247208d3b0e0c` |
| #1144 | [WABCO ABS E: 92 триады и защита от ложных совпадений](../../editorial/wabco-abs-e-wheel-sid/README.md) | `6266b21398ff78c25c975a9aee93e573826b6cbd` |
| #1140 | [WABCO mBSP: 113 указателей контроля ЭБУ](../../editorial/wabco-mbsp-ecu-integrity/README.md) | `9be7d2340cec75bc6572ac631ea0e02ce9fce908` |
| #1129 | [WABCO mBSP: 134 указателя ESC и импульсных колец](../../editorial/wabco-mbsp-esc-wheel-reference/README.md) | `cb9c3218c42bccb7a6039a2aa88f28349ff62643` |
| #1124 | [WABCO mBSP: 84 пары по оси, стороне и узлу](../../editorial/wabco-mbsp-wheel-abs/README.md) | `90e6c6982be66d66870a6a1e858c97d53045a74e` |
| #1120 | [WABCO EAP: 22 пары и разделение трёх справочников](../../editorial/wabco-eap-mm1696/README.md) | `1d10a6b1db34d4b534eb5c2a0d5fed87e1c4077c` |

Из корня репозитория запустить `python3 docs/editorial/wabco-review-batch-20261212/verify.py`. Требуется Node для четырёх исходных JavaScript-проверок. Воспроизведение чтения оригинальных PDF опциональными параметрами старых проверок не входит в этот общий прогон; оно проводится с RBAC/правами и точным исходным изданием отдельно. Запуск не импортирует данных, не обращается к продакшену и не подтверждает применимость к VIN.
