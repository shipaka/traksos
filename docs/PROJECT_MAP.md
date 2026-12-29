# TrakSOS · карта проекта для разработки и проверки

### Mini · уточнение исполнения двигателя и поиск кодов ЯМЗ (#447, этап 5)

В меню мастера «Диагностика» → «Автоматический поиск» → «Поиск по двигателю и ЭБУ». При совпадении номера детали или кода выводится только справка. Источники ниже подтверждают разные вещи. Технический каталог помогает опознать машину, электрическая схема указывает линию, а для чтения нужен ещё документированный сервис. Ответ оборудования на этих машинах не проверялся.

- В группе двигателей из 680 названий у 327 есть технические сведения. Из них у 65 есть варианты по схеме, у 262 только справка. Осталось 353. На этом этапе добавлены сведения по 144 обозначениям из 23 марок и условные варианты опроса для 31 из них по 10 маркам. Из 31 названия 30 используют штатный читатель J1939, один — классический OBD двигателя. Поиск учитывает также 204 обозначения по схеме за пределами группы. Названия из каталога могут описывать одно шасси.
- В меню схем всего 269 обозначений по 30 маркам, 1 908 сочетаний с годом и 3 432 варианта, из них 358 добавлены здесь. Из первоначальных 1 801 в этой ветке остаются 1 662 без отдельного плана. При отдельном учёте 186 совпадений в #2366 на 0c1ee28e вне обоих списков 1 476. Это сравнение двух веток до слияния.
- У Dongfeng DFA сверить модификацию, табличку, дату выпуска по конкретному ОТТС, номер ECM, диагностический сервис двигателя, разводку и одну скорость. Одна буква M соответствует 5154 на C100 и 5168 на C120. Не переносить на ZD30, другие годы и редакции. Для китайских исполнений применять ограничения GB 17691-2018 F.4.7.3. Наличие China VI не означает подтверждённый J1939. Нужна отдельная проверка J1939-73 и DM1/DM2. Для ISO 27145 этот путь не применять.
- На W900B/L подтверждать именно чёрный резьбовой Type I 250 кбит/с и распиновку переходника. На Sterling AT9500 сверять опцию 160-012 и фактическую схему. Для 160-010 не выбирать J1939. На КАМАЗ-65806 разрешён только обычный моторный OBD после проверки указанной в меню комплектации, без подстановки адресов кабины Mercedes. Полный индекс В9 для МАЗ-5340 и 6312 обязателен. Годы служат ограничителем поиска и не подтверждают годы производства конкретного варианта. Новых команд адаптера нет.
- ЯМЗ-5340 / 536. Ввод «ЯМЗ 536 1-2-4», «ЯМЗ 5340 Б2 SPN 168 FMI 4», «ЯМЗ 536 KTS 543», «ЯМЗ 536 АСКАН 22». В руководстве [5340.3902250 ИС](https://vk-sto.by/DOC/MAZ/instr_diag_yamz5340-536.pdf) сверять §3, рис. 47 и приложение Б. Дополнительная сверка по публикациям [Б1 без системы бортовой диагностики](https://acu.su/code/ymz/131.html) и [Б2 с системой бортовой диагностики](https://acu.su/code/ymz/132.html). Две публикации одной таблицы не являются независимыми испытаниями. Оставлены только совпадающие числовые комбинации в пределах каждой таблицы. Включено 425 разных сочетаний для 147 кодов вспышек, 393 в Б1 и 376 в Б2, 344 совпадают. Остальные строки, включая неоднозначное выравнивание столбцов, не достраивать. Названия узлов сокращены. Применимость проверять по инструкции двигателя, не по виду разъёма. Чужие моторы, номера цилиндров 7 и 8 и определение причин по единственной вспышке исключены.

<details>
<summary>Указатель документов для 144 обозначений. Названия сокращены для поиска</summary>

**Ambertruck**

- JL · JX493ZLQ4. [wroom.ru 1](https://wroom.ru/cars/ambertruck/jl/spec/1)
- JM · JM 55 · JX 493 / JM 75 и 93 · JX 4D30. [ambertruck.by 2](https://ambertruck.by/catalog/ambertruck-jm/)
- SM · Турбодизель 170 л.с. · 592 Н·м. [ambertruck.ru 3](https://ambertruck.ru/about/news/novie-avtomobili-ambertruck-sm-dostupni-dlya-prodazhi/)

**BAW**

- Tonik, Tonik 33463 · 33463 · G4AC. [sd652bdd95dd972a2.jimcontent.com 4](https://sd652bdd95dd972a2.jimcontent.com/download/version/1645554800/module/11650920772/name/BAW%2033463%20Tonik%20Truck%20Spare%20Parts%20Catalog%20PDF.pdf)

**Dongfeng**

- C80, C80S, C80N · DFA · Cummins ISF3.8s5154. [hpt.su 5](https://hpt.su/documents/otts/%D1%82%D1%81-ru-e-cn.%D0%B0%D0%B158.01184.html), [bazaotts.ru 6](https://bazaotts.ru/otts/ts-ru-e-cn-ab58-01184-r3), [drom.ru 7](https://www.drom.ru/catalog/lcv/dongfeng/c80/2024/), [voronezh.mirtm.ru 8](https://voronezh.mirtm.ru/catalog/shassi/)
- C100, C100T · DFA · C100T/S/M · ISF3.8s5154. [hpt.su 5](https://hpt.su/documents/otts/%D1%82%D1%81-ru-e-cn.%D0%B0%D0%B158.01184.html), [bazaotts.ru 6](https://bazaotts.ru/otts/ts-ru-e-cn-ab58-01184-r3), [major-df.ru 9](https://major-df.ru/wp-content/uploads/2023/09/c100_booklet.pdf)
- C100, C100N · DFA · C100N/L · ISF3.8S5168. [hpt.su 5](https://hpt.su/documents/otts/%D1%82%D1%81-ru-e-cn.%D0%B0%D0%B158.01184.html), [bazaotts.ru 6](https://bazaotts.ru/otts/ts-ru-e-cn-ab58-01184-r3), [major-df.ru 9](https://major-df.ru/wp-content/uploads/2023/09/c100_booklet.pdf)
- C120, C120S, C120T · DFA · C120T/S · ISF3.8s5154. [hpt.su 5](https://hpt.su/documents/otts/%D1%82%D1%81-ru-e-cn.%D0%B0%D0%B158.01184.html), [bazaotts.ru 6](https://bazaotts.ru/otts/ts-ru-e-cn-ab58-01184-r3), [all-dongfeng.ru 10](https://all-dongfeng.ru/wp-content/uploads/2023/09/c120_booklet.pdf)
- C120, C120N, C120L · DFA · C120M/N/L · ISF3.8S5168. [hpt.su 5](https://hpt.su/documents/otts/%D1%82%D1%81-ru-e-cn.%D0%B0%D0%B158.01184.html), [bazaotts.ru 6](https://bazaotts.ru/otts/ts-ru-e-cn-ab58-01184-r3), [all-dongfeng.ru 10](https://all-dongfeng.ru/wp-content/uploads/2023/09/c120_booklet.pdf)
- Z80, Z80S, Z80N, Z80L · DFA · ZD30D15-5N. [hpt.su 5](https://hpt.su/documents/otts/%D1%82%D1%81-ru-e-cn.%D0%B0%D0%B158.01184.html), [bazaotts.ru 6](https://bazaotts.ru/otts/ts-ru-e-cn-ab58-01184-r3), [trakt.kz 11](https://trakt.kz/dongfeng-v-kazahstane/)
- Z55, Z55N · ZD30D15-5N · 3,0 л. [dongfengcenter.ru 12](https://dongfengcenter.ru/models/z55/), [dongfengspb.ru 13](https://dongfengspb.ru/catalog/bortovyie-avtomobili-dongfeng/bortovoj-avtomobil-dongfeng-z55n-56m-tentovannyij-s-zadnimi-vorotami-156), [trakt.kz 11](https://trakt.kz/dongfeng-v-kazahstane/)
- C180 · Cummins ISD300 50 · 6,7 л. [trakt.kz 11](https://trakt.kz/dongfeng-v-kazahstane/)
- Tianjin, DFH · Tianjin KR · DFH1180EX7 · B6.2NS6B245. [dealerm.360che.com 14](https://dealerm.360che.com/29651/price167274.html), [mee.gov.cn 15](https://www.mee.gov.cn/ywgz/fgbz/bz/bzwb/dqhjbh/dqydywrwpfbz/201807/W020260430500008289846.pdf)
- Tianlong · Tianlong KL · DFH4250D4 · DDi11E465-60. [dealerm.360che.com 16](https://dealerm.360che.com/47769/price92623.html), [mee.gov.cn 15](https://www.mee.gov.cn/ywgz/fgbz/bz/bzwb/dqhjbh/dqydywrwpfbz/201807/W020260430500008289846.pdf)

**FAW**

- CA4180 · J6E · CA4180P66K24E6 · CA6DM3-56E6. [dealer.360che.com 17](https://dealer.360che.com/29592/news_6137222.html), [mee.gov.cn 15](https://www.mee.gov.cn/ywgz/fgbz/bz/bzwb/dqhjbh/dqydywrwpfbz/201807/W020260430500008289846.pdf)
- CA4250 · J6P · CA4250P66K24T1E6 · CA6DM2-46E66. [dealerm.360che.com 18](https://dealerm.360che.com/788/price157846.html), [dealerm.360che.com 19](https://dealerm.360che.com/31804/news_6883015.html), [mee.gov.cn 15](https://www.mee.gov.cn/ywgz/fgbz/bz/bzwb/dqhjbh/dqydywrwpfbz/201807/W020260430500008289846.pdf)
- CA3252 · CA3252P2K2T1A · CA6DL2-35E3. [s6dc2dc82dd3d959c.jimcontent.com 20](https://s6dc2dc82dd3d959c.jimcontent.com/download/version/1549466070/module/8251824715/name/FAW%20CA3252%20Service%20Manual.pdf)

**Ford Trucks**

- 1838T · Cargo · Ecotorq 9,0 л. [zinref.ru 21](https://www.zinref.ru/000_uchebniki/05300_transport_2/076_tehnicheskie_harakteristiki_gruzovikov/060.htm)
- 1846T · Cargo · 10,3 л VGT · 460 л.с.. [zinref.ru 22](https://www.zinref.ru/000_uchebniki/05300_transport_2/076_tehnicheskie_harakteristiki_gruzovikov/059.htm)

**Forland**

- 3 · 4F25TC2. [forland-russia.ru 23](https://forland-russia.ru/models/forland-3?trade_source=model_widget)
- 8 · ISF3.8s5154 · 112 кВт. [forland-russia.ru 24](https://forland-russia.ru/media-link/forland-8-izoterma-specifikaciya), [forland-russia.ru 25](https://forland-russia.ru/models/forland-8?trade_source=model_widget)
- 12 · ISF 4.5S5210. [forland-russia.ru 26](https://forland-russia.ru/models/forland-12?trade_source=model_widget)

**Foton**

- Aumark S1 · BJ1088VEJEA-F3 · F2.8NS6B156. [product.360che.com 27](https://product.360che.com/m397/99304_index.html), [mee.gov.cn 15](https://www.mee.gov.cn/ywgz/fgbz/bz/bzwb/dqhjbh/dqydywrwpfbz/201807/W020260430500008289846.pdf)
- Auman EST-A · 6×4 · Cummins X13-560. [360che.com 28](https://www.360che.com/news/190416/109269.html)
- Aumark S, S85 · S85 · ISF3.8s5154. [aumark-trucks.ru 29](https://aumark-trucks.ru/), [foton-tp.ru 30](https://foton-tp.ru/catalog/)
- Aumark S, S35, S65 · S35 / S65 · ISF2.8s5148T. [aumark-trucks.ru 29](https://aumark-trucks.ru/), [foton-tp.ru 30](https://foton-tp.ru/catalog/)

**HOWO**

- MAX · ZZ4257V344KF1 · WP13.480E62. [dealerm.360che.com 31](https://dealerm.360che.com/45551/price163369.html), [mee.gov.cn 15](https://www.mee.gov.cn/ywgz/fgbz/bz/bzwb/dqhjbh/dqydywrwpfbz/201807/W020260430500008289846.pdf)
- TX · ZZ4257V324GF1 · WP10H400E62. [dealerm.360che.com 32](https://dealerm.360che.com/7091/price106675.html), [mee.gov.cn 15](https://www.mee.gov.cn/ywgz/fgbz/bz/bzwb/dqhjbh/dqydywrwpfbz/201807/W020260430500008289846.pdf)
- Tongshuai · ZZ5047CCYG3315F142 · WP25Q160E62. [product.360che.com 33](https://product.360che.com/m910/227700_index.html), [mee.gov.cn 15](https://www.mee.gov.cn/ywgz/fgbz/bz/bzwb/dqhjbh/dqydywrwpfbz/201807/W020260430500008289846.pdf)

**Hyundai**

- HD120 · D6BR / D6GA2B / D6GA224. [hyundai.com 34](https://www.hyundai.com/content/dam/hyundai/et/en/data/marketing/brochure/product/hd120-210/13hd120.pdf)
- HD170, HD250, HD260 · D6AB · 11,149 л. [autoopt.ru 35](https://www.autoopt.ru/articles/products/4907569)
- HD270, HD320, HD500 · D6AC. [autoopt.ru 35](https://www.autoopt.ru/articles/products/4907569)
- HD320, HD700, HD1000 · D6CA · 12,92 л. [autoopt.ru 35](https://www.autoopt.ru/articles/products/4907569)
- Mighty, Mighty EX8 · EX8 · D4CC Евро-5. [hyundai-petersburg.ru 36](https://www.hyundai-petersburg.ru/css/image/new/mighty/tech-EX8.pdf)
- Mighty, Mighty EX9 · EX9 · D4GA Евро-5. [tablogix.ru 37](https://tablogix.ru/upload/medialibrary/18d/18d734ad5b1e497576446a84c228e4ec.pdf)

**International**

- 9200i, 9900i · PayStar / 9000i · S08316 / 0000011981. [device.report 38](https://device.report/m/a81b67b3b46710e9323967966961ff1c2ee4b54ea7a7dd4692ac53c8ecb65c7d.pdf), [international.com 39](https://www.international.com/-/media/project/tratongroup/international/international/vehicles/resources/tem-body-builder/body-resources-media/circuit-diagrams-documents/0000011981.pdf?rev=361a7674242044f7acc6e2abdfa34c18)

**Isuzu**

- N75.150, N75.175 · Великобритания · 4JZ1 · 3,0 л. [isuzutruck.co.uk 40](https://isuzutruck.co.uk/sales/)
- N75.190 · Великобритания · 4HK1E6-E / 4HK1E6C-D. [isuzutruck.co.uk 41](https://www.isuzutruck.co.uk/products/n75-190e-box-tuckaway/), [allportsgroup.co.uk 42](https://www.allportsgroup.co.uk/wp-content/uploads/sites/2/2024/11/Isuzu-Spec-Sheet-Forward-N75_190-1.pdf)

**JAC**

- N180 · ISD245 50 / ISD285 52. [holding-nvz.ru 43](https://holding-nvz.ru/katalog/harakteristiki-shassi-jac/page/2)
- N350 · WP10.350E53. [holding-nvz.ru 43](https://holding-nvz.ru/katalog/harakteristiki-shassi-jac/page/2)
- N410 · WP12.430E50. [holding-nvz.ru 43](https://holding-nvz.ru/katalog/harakteristiki-shassi-jac/page/2)

**Kenworth**

- K200 · Австралия · Cummins X15 Euro V. [s3-ap-southeast-2.amazonaws.com 44](https://s3-ap-southeast-2.amazonaws.com/imotor-cms/files_cms/38512_k200-brochure-2019.pdf)
- T610 · Австралия · Cummins X15. [kenworth.com.au 45](https://www.kenworth.com.au/wp-content/uploads/2025/02/Kenworth_T610_Series_Brochure.pdf)
- T659 · Австралия · Cummins X15 Euro V. [kenworth.com.au 46](https://www.kenworth.com.au/wp-content/uploads/dlm_uploads/2026/04/Kenworth-T659-Specifications-2026.pdf)
- T410 · Австралия · PACCAR MX-13. [kenworth.com.au 47](https://www.kenworth.com.au/wp-content/uploads/2025/03/T410-Series-Drivers-Handbook-Aug-2023-Y53-1404.pdf#page=133)
- W900B, W900L · W900 · Deutsch 9 Type I. [kenworth.com 48](https://www.kenworth.com/media/y03lcv1a/kenworth_w900_brochure.pdf), [manuals.plus 49](https://manuals.plus/m/82399b0bc620c9ff835378732f1b8750bce3ccc69b9f8d9f4740179276befe47.pdf), [scribd.com 50](https://www.scribd.com/document/504400783/km815001-1)

**SITRAK**

- G series · G7S · ZZ4256W324HF1B · MC13H.54-61. [dealerm.360che.com 51](https://dealerm.360che.com/50023/price153029.html), [mee.gov.cn 15](https://www.mee.gov.cn/ywgz/fgbz/bz/bzwb/dqhjbh/dqydywrwpfbz/201807/W020260430500008289846.pdf)
- C7H MAX · MC13.48-50 · 480 л.с. / MT. [sitrak.ru 52](https://sitrak.ru/tech/sitrak/c7h-max/), [t-tr.ru 53](https://t-tr.ru/upload/iblock/41c/3ibxq9nj7l570d0f0rb8zcp87y4tzjr5.pdf)
- C7H ZZ3256V384ME · Самосвал · MC11.40-50 / MC13.48-50. [tp-sinotruk.ru 54](https://tp-sinotruk.ru/catalog/), [sinotruk-volga.ru 55](https://sinotruk-volga.ru/)
- C7H ZZ4186V391HE · Тягач · MC13.48-50. [tp-sinotruk.ru 54](https://tp-sinotruk.ru/catalog/)

**Shacman**

- H6000, SX 425 · H6000 · SX4259RD4Q1 · WP13H600E68. [yunshuren.com 56](https://www.yunshuren.com/product-18174.html), [yunshuren.com 57](https://www.yunshuren.com/product-88079.html), [mee.gov.cn 15](https://www.mee.gov.cn/ywgz/fgbz/bz/bzwb/dqhjbh/dqydywrwpfbz/201807/W020260430500008289846.pdf)
- SX 331 · X3000 · SX33195D406 · WP13.550E62. [dealerm.360che.com 58](https://dealerm.360che.com/29260/price123329.html), [dealerm.360che.com 59](https://dealerm.360che.com/46151/price114517.html), [mee.gov.cn 15](https://www.mee.gov.cn/ywgz/fgbz/bz/bzwb/dqhjbh/dqydywrwpfbz/201807/W020260430500008289846.pdf)
- L5000 · SX1189LA501F2 · WP4.6NQ220E61A. [product.360che.com 60](https://product.360che.com/m550/137703_index.html), [yunshuren.com 61](https://www.yunshuren.com/product-18537.html), [mee.gov.cn 15](https://www.mee.gov.cn/ywgz/fgbz/bz/bzwb/dqhjbh/dqydywrwpfbz/201807/W020260430500008289846.pdf)

**Sterling**

- AT9500 · DC 160-010 / 160-012. [nj.gov 62](https://www.nj.gov/treasury/purchase/noa/attachments/a2160-spec.pdf)
- LT9500 · LT9500 · плоское стекло · Type I. [12voltdoesit.com 63](https://12voltdoesit.com/docs/Telematics%20-%20SmartDrive/SR4-VSASterlingRev5.pdf)

**Zil**

- 130 · ЗИЛ-130 / 157Д. [drom.ru 64](https://www.drom.ru/catalog/zil/engine/)
- 131 · ЗИЛ-131 / 5081 / Д-245.20. [drom.ru 64](https://www.drom.ru/catalog/zil/engine/)
- 133 · 133Г1 / 133ГЯ. [amo-zil.ru 65](https://www.amo-zil.ru/legendavto), [drom.ru 64](https://www.drom.ru/catalog/zil/engine/)
- 133ГЯ · КамАЗ-740. [amo-zil.ru 65](https://www.amo-zil.ru/legendavto)
- 157 · ЗИЛ-157КД. [amo-zil.ru 65](https://www.amo-zil.ru/legendavto), [automotor.ru 66](https://www.automotor.ru/product/ZIL_157)
- 4331, 4333 · ЗИЛ-645 / 508.10. [drom.ru 64](https://www.drom.ru/catalog/zil/engine/)
- 433360 · ЗИЛ-508.10. [autoopt.ru 67](https://www.autoopt.ru/auto/encyclopedia/truck/zil/mark/zil-433360)
- 433362 · ЗИЛ-508.10. [krc-zil.ru 68](https://krc-zil.ru/gruzovik/-433362.html)
- 4421 · 442100 · ЗИЛ-645 / 442160 · ЗИЛ-508.10. [wroom.ru 69](https://wroom.ru/cars/zil/4421)
- 4505 · ЗИЛ-508.10. [drom.ru 64](https://www.drom.ru/catalog/zil/engine/)
- 4514 · Шасси 133Д42. [wroom.ru 70](https://wroom.ru/cars/zil/4514)

**Валдай**

- 33 · Cummins ISG12E5 · 398 л.с.. [ru.wikipedia.org 71](https://ru.wikipedia.org/wiki/%D0%92%D0%B0%D0%BB%D0%B4%D0%B0%D0%B9_33)
- 45 · Cummins ISG12E5 · 471 л.с.. [avtogaz.ru 72](https://www.avtogaz.ru/models/valdai-45/tyag/specifications/)

**ГАЗ**

- 52 · 52-01 / 03 / 04 / 06 · К126И. [tmpekar.ru 73](https://tmpekar.ru/catalog/toplivnaya-sistema/karbyuratory-dlya-avtomobiley-i-avtobusov/k126i-1107010/)
- 53, 3307 · ЗМЗ-53 / 511. [autoopt.ru 74](https://www.autoopt.ru/articles/products/9528038)
- 66 · ЗМЗ-66-06 / 513. [autoopt.ru 74](https://www.autoopt.ru/articles/products/9528038)
- Садко 9 · ЯМЗ-534 · 169 л.с.. [avtogaz.ru 75](https://www.avtogaz.ru/models/sadko-9/bort/specifications/), [vk-sto.by 76](https://vk-sto.by/DOC/MAZ/instr_diag_yamz5340-536.pdf)

**КамАЗ**

- 43114, 43115, 4326, 53228, 54115 · 740.11-240 / 740.30-260. [automotor.ru 77](https://www.automotor.ru/page/kamaz-primenenie), [kamremcentr.ru 78](https://kamremcentr.ru/modelnyj-ryad-dvigatelej-kamaz/), [tmufa.ru 79](https://www.tmufa.ru/upload/iblock/fa7/ustanovka_i_privod_tnvd.pdf)
- 43114 · 740.65-240 · с 2006 года. [jaltest.com 80](https://www.jaltest.com/ru/pokrytie/1/106/892/%D0%B3%D1%80%D1%83%D0%B7%D0%BE%D0%B2%D0%B8%D0%BA/kamaz/43114/)
- 4350 · 740.31-1000412. [kamremcentr.ru 78](https://kamremcentr.ru/modelnyj-ryad-dvigatelej-kamaz/)
- 44108 · 740.30-1000402-70 / 71. [kamremcentr.ru 78](https://kamremcentr.ru/modelnyj-ryad-dvigatelej-kamaz/)
- 6350 · 740.50-360. [automotor.ru 77](https://www.automotor.ru/page/kamaz-primenenie)
- 63502 · 740.51-1000402-01 / 740.50-1000412-16. [kamremcentr.ru 78](https://kamremcentr.ru/modelnyj-ryad-dvigatelej-kamaz/)
- 65226, 65228 · Cummins ISXe15. [autoopt.ru 81](https://www.autoopt.ru/articles/products/2565934)
- 65805 · Атлант · КАМАЗ-910.10-550. [cdn.vestikamaza.ru 82](https://cdn.vestikamaza.ru/uploads/gazeta/288284.pdf)
- 65955 · К5 · КАМАЗ-910.50-560. [kamaz.ru 83](https://kamaz.ru/catalog/models/sedelnye-tyagachi/kamaz-65955-yftn9/)
- 65806 · 65806-002-68 · T5 · Mercedes OM457LA.V/4. [ru.kamaz.az 84](https://ru.kamaz.az/%D0%BF%D1%80%D0%BE%D0%B4%D1%83%D0%BA%D1%86%D0%B8%D1%8F/%D1%81%D0%B5%D0%B4%D0%B5%D0%BB%D1%8C%D0%BD%D1%8B%D0%B5-%D1%82%D1%8F%D0%B3%D0%B0%D1%87%D0%B8/item/80-kamaz-65806-002-68-t5.html), [kamaz.kz 85](https://kamaz.kz/inform/spravochnik/65806/), [en.ppt-online.org 86](https://en.ppt-online.org/833482)

**КрАЗ**

- 250, 255, 256, 257, 258 · Семейство ЯМЗ-238М2. [krasparus.ru 87](https://www.krasparus.ru/static/up/images/page/0016/katalog-izdelij-yazda-2008.pdf)
- 260 · ЯМЗ-238Л. [krasparus.ru 87](https://www.krasparus.ru/static/up/images/page/0016/katalog-izdelij-yazda-2008.pdf)
- 6510 · ЯМЗ-238М2-4. [din76.ru 88](https://din76.ru/upload/medialibrary/647/primenyaemost_dvigatelei_yamz.pdf), [automotor.ru 89](https://www.automotor.ru/page/katalog_ymz_auto)
- 65055, 65032 · ЯМЗ-238Б-2. [automotor.ru 89](https://www.automotor.ru/page/katalog_ymz_auto), [din76.ru 88](https://din76.ru/upload/medialibrary/647/primenyaemost_dvigatelei_yamz.pdf)
- 6322 · ЯМЗ-238Б-5. [automotor.ru 89](https://www.automotor.ru/page/katalog_ymz_auto)
- 6443 · 64431 · ЯМЗ-238БЕ-2. [din76.ru 88](https://din76.ru/upload/medialibrary/647/primenyaemost_dvigatelei_yamz.pdf)

**МАЗ**

- 437040 · ММЗ Д-245.9Е2. [mazcom.ru 90](https://mazcom.ru/upload/iblock/1e3/1e34914a5b08f1119dce748fad96ef15.pdf)
- 437043 · ММЗ Д-245.30Е3 · Bosch EDC7. [mazcom.ru 90](https://mazcom.ru/upload/iblock/1e3/1e34914a5b08f1119dce748fad96ef15.pdf)
- 4380 · 438041 · Д-245.30Е2 / 438043 · Д-245.30Е3. [mazcom.ru 91](https://mazcom.ru/upload/iblock/2d2/2d22e0511cb37483a7baa0df95c1309b.pdf)
- 437130 · Deutz BF4M1013FC · EDC 16. [mazcom.ru 92](https://mazcom.ru/upload/iblock/843/84305bdbf05207cd4d1e475df48d5907.pdf), [hpt.su 93](https://hpt.su/documents/otts/%D1%80%D0%BE%D1%81%D1%81-by.%D0%BC%D1%8220.%D0%B502470.html)
- 5340, 6312 · 5340В9 / 6312В9 · ЯМЗ-651 · Bosch EDC7. [delzap.ru 94](https://delzap.ru/netcat_files/userfiles/6430V7_6430V9_5440V3_5440V5.pdf)
- 5440B, 6312B, 6430B · В7 · ЯМЗ-6511 / В9 · ЯМЗ-651. [delzap.ru 94](https://delzap.ru/netcat_files/userfiles/6430V7_6430V9_5440V3_5440V5.pdf)
- 6501B · 6501В9 · ЯМЗ-651.10. [mig-kama.ru 95](https://mig-kama.ru/up/maz/19_6501b9.pdf)
- 6501C · 6501С5-520-000 или 580-000 · ЯМЗ-53603.10. [altaimaz.ru 96](https://altaimaz.ru/shop/cargo-vehicles/dump-trucks/samosval_maz-6501c5-520-000_maz-6501c5-580-000/)
- 5440E · 5440Е9-520-031 · Mercedes OM501LA V. [maz.ru 97](https://www.maz.ru/catalog/cargo/sedelnye-tjagachi/4x2/maz-5440e9/sedelnyy-tyagach-maz-5440e9-520-031/)
- 53371 · ЯМЗ-236М2-1. [automotor.ru 89](https://www.automotor.ru/page/katalog_ymz_auto)
- 53363, 6422 · 53363 / 64229 · ЯМЗ-238Д1. [automotor.ru 89](https://www.automotor.ru/page/katalog_ymz_auto)
- 54329 · ЯМЗ-238М2-5. [automotor.ru 89](https://www.automotor.ru/page/katalog_ymz_auto)

**Урал**

- 375, 377 · ЗИЛ-375 · бензиновый V8. [autoopt.ru 98](https://www.autoopt.ru/auto/encyclopedia/truck/ural/mark/ural-375)
- 4420 · 4420-31 · ЯМЗ-238М2. [shop.uralaz.ru 99](https://shop.uralaz.ru/upload/iblock/100/uej69u7h1gr8bqbip16f8azv7y37t910.pdf), [automotor.ru 89](https://www.automotor.ru/page/katalog_ymz_auto)
- 5323 · 5323-20 / 21 / 22 · ЯМЗ-236БЕ-1. [automotor.ru 89](https://www.automotor.ru/page/katalog_ymz_auto)
- 6470 · ЯМЗ-7601.10 или 7511.10. [ural-skat.ru 100](https://ural-skat.ru/docs/Sedelnyi_tiagach_Ural_6470_Rukovodstvo_po_ekspluatatcii.pdf)

</details>

### Mini · поиск двигателя, ЭБУ и условный выбор по схеме (#447, этап 4)

«Диагностика» → «Автоматический поиск» → «Поиск по двигателю и ЭБУ». Доступ мастера. Для поиска подойдут модель, название мотора, маркировка контроллера или номер детали из MiniEngineIdentity. На карточке с доступным выбором откройте год и укажите точное исполнение. Возврат сохраняет запрос. Способ чтения выбирается заново даже при единственном совпадении в справочнике.

- Поиск объединяет 238 обозначений из MiniEngineDiagram.index и 183 обозначения с дополнительными сведениями о двигателе, блоке или подключении. Пересечение составляет 34. Для 149 справочных позиций нет кнопки перехода к опросу. Латиница в индексе не заменяет кириллицу. Похожее написание марки помогает искать, но в план передаётся только исходный ключ.
- Артикул показывает все совпадения справочника без выбора автомобиля. Например, у 4921776 два семейства. Для кодов обязательна явная маркировка двигателя. Проверить «4HK1 P0087», «6HK1 P0087» и «6HK1 Flash 38». Последний запрос сохраняет оба варианта, P0079 и P0080. Используются существующие таблицы MiniIsuzu4HK1 и MiniIsuzuFgCodes в пределах их годов и рынков.
- В новой группе из 680 названий у 34 появились условные варианты чтения, 25 по J1939 и 9 через классический OBD двигателя. Годы ограничивают поиск. Числа учитывают названия, включая полные и короткие обозначения одной машины. В меню схем сейчас 29 марок, 238 обозначений, 1 722 сочетания с годом и 3 074 варианта с учётом сетей и моторов.
- Выбор по схеме сохраняет обязательные подтверждения мастера. Фотография или номер ЭБУ не определяют диагностический транспорт. Требуются сервисный канал, кабель, полярность, питание, скорость и поддерживаемые диагностические службы по документации конкретного шасси. Общая моторная диагностика не заменяет доступ к ошибкам ABS и КПП. Без подтверждения не запускать. Здесь нет новых пакетов CDP+, записи в блок или автоматической смены сети.
- У Mack MD VECU5 проверять только схему US2021 с DL10 Cummins на C/D 500. DL1 F/G 250 остаётся отдельно. У SITRAK Nano+TFT со схемой 2022 и VCU A104 отдельно сверить P-CAN J1939 11/12 250 и D-CAN UDS 6/14. Из этого пункта доступна только первая линия. Для Isuzu FU23 и B-31 нужны Euro 4 и дополнительное подтверждение ISO 15765-4 с ISO 15031-5. Вариант B-79 без питания на 16 исключён.
- Предел доказательств для JAC, КамАЗ Компас, ГАЗ, Foton, МАЗ, Урал и Canter различается по источникам. Каталоги и ОТТС подтверждают лишь перечисленные исполнения. Внешняя разводка, скорость и доступность DM1/DM2 остаются условиями проверки на конкретном автомобиле. Для К4 с OM 457 также отдельно проверить MR2 и обычный OBD двигателя. Передавать команды по одному совпадению маркировки нельзя.

Проверки в MiniEngineLookupTest, MiniEngineDiagramTest, MiniVerifiedNetworkChoiceTest, MiniChassisServiceLinesTest, MiniDriverPlanTest и MiniShacmanReadTest. На Android отдельно проверить права, сохранение строки поиска, возврат из выбора года и ручное подтверждение. При физической проверке CDP+ записать исполнение, разъём, выбранную сеть, ответ двигателя и статус чтения ошибок по каждому блоку. Отсутствие ответа не считать пустым списком.

<details>
<summary>Документы для новых вариантов чтения и справок по семействам</summary>

Нормативные документы задают допустимые протоколы. Схемы и руководства нужно сопоставлять по рынку, номеру исполнения и редакции. Каталоги диагностических систем служат источником для идентификации. Ссылки на копии и сторонние каталоги требуют проверки по заводской документации.

**BAW**

- Справка · Fenix, Fenix 33460, Fenix 33462. [jmc-motors.ru 1](https://jmc-motors.ru/img/baw-instruction.pdf), [orionspb.ru 2](https://orionspb.ru/instruction/radar_d/Prestige_V55_BAW-euro3.pdf#page=2)

**Beiben**

- Справка · NG80, V3. [jaltest.com 3](https://www.jaltest.com/en/coverage/1/369/TRUCK/beiben/)

**Daewoo**

- Справка · Novus, Prima. [jaltest.com 4](https://www.jaltest.com/en/coverage/1/161/7126/camion-diagnosis/tata-daewoo-diagnosis/novus-engine-doosan-diagnosis/), [jaltest.com 5](https://www.jaltest.com/en/coverage/17/1/161/3657/truck/tata-daewoo/novus/), [jaltest.com 6](https://www.jaltest.com/en/coverage/17/1/161/3656/truck/tata-daewoo/prima/)

**Dayun**

- Справка · CGC, DYX. [jaltest.com 7](https://www.jaltest.com/en/coverage/1/388/24186/lkw/dayun/cgc-series/), [jaltest.com 8](https://www.jaltest.com/en/coverage/1/388/6751/lkw/dayun/dyx-series/)

**Dongfeng**

- Справка · DFL3250A2, DFL5318A. [fcaraustralia.com.au 9](https://fcaraustralia.com.au/wp-content/uploads/2021/04/Dongfeng-Heavy-Truck-V5.89.pdf#page=1)

**FAW**

- Справка · CA3250, CA3310, J6. [fawtrucks-global.com 10](https://www.fawtrucks-global.com/uploads/file/20250929/a5c1b857e95d8866683bdad7da629d80.pdf#page=1), [fawtrucks-global.com 11](https://www.fawtrucks-global.com/uploads/file/20210701/2ac6d5bf4188075191808ea5349e3723.pdf#page=1), [patlas.net 12](https://patlas.net/?brand=faw&cat=vehicle), [manualslib.com 13](https://www.manualslib.com/manual/2584863/Faw-J6-Jiefang-Iv-Series.html?page=119), [manualslib.com 14](https://www.manualslib.com/manual/2584863/Faw-J6-Jiefang-Iv-Series.html?page=193)

**Ford Trucks**

- Справка · Cargo. [scribd.com 15](https://www.scribd.com/document/1007849697/ASM-TRHCV-5818-F-MAX-Ve-16MY-Icin-Yeni-Seviye-Diagnostik-CAN-Hat-De%C4%9Fi%C5%9F-Cih)

**Foton**

- Проверка по схеме · Aumark S100, Aumark S120, S100, S120. [foton-don.ru 16](https://foton-don.ru/light-duty-trucks/foton-s100), [xn--90abj1cm2d.xn--p1ai 17](https://xn--90abj1cm2d.xn--p1ai/blok/cummins-cm22xx/), [foton.com.ru 18](https://www.foton.com.ru/foton-s120-2024)
- Справка · Auman, Auman EST-M, EST M. [oss-public.fcar.com 19](https://oss-public.fcar.com/public/car-file/a7/cf/cardb/diesel/bqfoton/v8.21/enfunc.pdf#page=22), [online.flipbuilder.com 20](https://online.flipbuilder.com/smqd/cyky/files/basic-html/page458.html), [online.flipbuilder.com 21](https://online.flipbuilder.com/smqd/cyky/files/basic-html/page1651.html), [online.flipbuilder.com 22](https://online.flipbuilder.com/smqd/cyky/files/basic-html/page184.html), [online.flipbuilder.com 23](https://online.flipbuilder.com/smqd/cyky/files/basic-html/page270.html)

**HOWO**

- Справка · T7H, ZZ331 T7S 430, ZZ425 420, ZZ425 N7 / NX. [deruna.com 24](https://deruna.com/sinotruk-catalog/12), [jaltest.com 25](https://www.jaltest.com/en/coverage/1/337/18436/truck/cnhtc-sinotruk/t7h/), [support.geotab.com 26](https://support.geotab.com/en-GB/oem-integration/doc/can-bus-guide)

**Hino**

- Справка · 300, 300 616, 300 716, 300 816, 300 916, 500, 700, FC, FD, FG, FL, FM, FT, GD, GH, GT, Profia, Ranger. [ru.scribd.com 27](https://ru.scribd.com/document/424156311), [jaltest.com 28](https://www.jaltest.com/en/coverage/1/943/lkw/hino-japan/), [hino.com.au 29](https://www.hino.com.au/uploads/pdf/specification/300-series/hsmy20hybrid-0720%20web.pdf#page=2), [hino.com.au 30](https://www.hino.com.au/uploads/spec/hino-300-916-wide-hybrid/#page=2), [hino.com.au 31](https://www.hino.com.au/uploads/pdf/specification/HSMY20816-917W-0321_WEB_%282%29.PDF#page=2), [jaltest.com 32](https://www.jaltest.com/en/coverage/1/203/3675/truck/hino/ranger500-series/), [ru.scribd.com 33](https://ru.scribd.com/document/520620997/Мануал-ДВС-Евро-4-Hino-500), [pdfcoffee.com 34](https://pdfcoffee.com/wiring-diagram-j08e-pdf-free.html), [jaltest.com 35](https://www.jaltest.com/en/coverage/17/1/203/3676/lkw/hino/profia700-series/), [mm-h.ru 36](https://mm-h.ru/upload/iblock/920/cyxilpyfz15osne249aalz5zunal321q.pdf#page=201), [5021.tips 37](https://www.5021.tips/ujanja/DOWNS/Hino%20Electrical%20Wiring%20Diagram.pdf#page=172), [smsdiesel.ie 38](https://www.smsdiesel.ie/en/commercials/hino/500-series-10181022102410271227132215271727242726-1)

**Hongyan**

- Справка · C500. [sih.tis.servision.com.cn 39](https://sih.tis.servision.com.cn/), [scribd.com 40](https://www.scribd.com/document/394582051/Cover-ENG-Heavy-Vehicle-pdf)

**Hyundai**

- Справка · HD65, HD72, HD78, Mighty EX5, Mighty EX6, Xcient. [sb2a810e50655803e.jimcontent.com 41](https://sb2a810e50655803e.jimcontent.com/download/version/1594567645/module/9003622520/name/Hyundai-HD-65-HD-72-HD-78-Wiring-Diagrams.pdf#page=32), [hyundai.com 42](https://www.hyundai.com/content/dam/hyundai/ww/en/images/footer/downloads/commercial/e-brochure/mighty-ebrochure.pdf#page=16), [hyundaicamiones.com.ec 43](https://www.hyundaicamiones.com.ec/wp-content/uploads/2023/06/FICHA-XCIENT-LIMITED-EDITION-OK2022-paginas-2.pdf#page=1), [jaltest.com 44](https://www.jaltest.com/en/coverage/17/1/160/6088/%D0%B3%D1%80%D1%83%D0%B7%D0%BE%D0%B2%D0%B8%D0%BA/hyundai/xcient/)

**Isuzu**

- Проверка по схеме · Elf, FSR, Forward, NLR, NMR, NPS, Npr. [st-spares.ru 45](https://st-spares.ru/image/catalog/Remont/isuzu/5.pdf#page=26), [manualslib.com 46](https://www.manualslib.com/manual/1417837/Isuzu-N-Series-2008.html?page=27), [scribd.com 47](https://www.scribd.com/document/369707846/lg4jjed-we-vn53-engine-control-system-4jj1), [scribd.com 48](https://www.scribd.com/document/599948250/ISUZU-4HK1-Engine-Function-Structure-Operation-FSS), [manuals-free.com 49](https://manuals-free.com/uploads/files/2021-10/1633686657_isuzu-4hk-1-engine-service-manual-kopija.pdf#page=88), [manualzz.com 50](https://www.manualzz.com/doc/70922644/isuzu-2008my-n-series-workshop-manual), [manualslib.com 51](https://www.manualslib.com/manual/2911724/Isuzu-2008my-N-Series.html), [manualslib.com 52](https://www.manualslib.com/manual/3063786/Isuzu-N-2008-Series.html), [isuzumex.com.mx 53](https://www.isuzumex.com.mx/socioComercial/Manuales%2C%20Euro%20V/VL08%20D-Gr_4HK1_GExp_MEX/01_ENGINE_4HK1/1A%284HK1%29-Troubleshooting.pdf#page=10), [isuzumex.com.mx 54](https://www.isuzumex.com.mx/socioComercial/Manuales%2C%20Euro%20V/VL08%20D-Gr_4HK1_GExp_MEX/04_BRAKE/18B%28%29-en.pdf#page=28), [isuzu-ekb.ru 55](https://isuzu-ekb.ru/public/cat/models/2-elfcat-n-series.pdf), [isuzu36.ru 56](https://isuzu36.ru/elf95), [isuzu.co.jp 57](https://www.isuzu.co.jp/world/company/investor/financial/pdf/annual07e_all.pdf#page=46), [isuzu.co.jp 58](https://www.isuzu.co.jp/world/company/investor/stock/pdf/invitation_121.pdf#page=26), [isuzu.co.jp 59](https://www.isuzu.co.jp/world/product/truck/), [isuzu.co.jp 60](https://www.isuzu.co.jp/faq/car/), [isuzu.com.au 61](https://www.isuzu.com.au/media/w0pkuuw4/iszs823_f_series_launch_brochure_mar22_web_single.pdf#page=20), [scribd.com 62](https://www.scribd.com/document/545215555/Isuzu-Engine-Control-System-6HK1-Model-2008-2009-MY-F-G-Series-Workshop-Manual), [isuzu11.ru 63](https://isuzu11.ru/upload/uf/8dd/396d2d3t39kuab25btrh4paxgndl8sl4/cat-forward.pdf#page=4), [scribd.com 64](https://www.scribd.com/document/757084295/ISUZU-F-G-0811LH), [pdfcoffee.com 65](https://pdfcoffee.com/isuzu-engine-control-system-6hk1-model-2008-2009-my-fampg-series-workshop-manual-pdf-free.html), [ru.scribd.com 66](https://ru.scribd.com/document/1041629737/1A-%D0%A1%D0%B8%D1%81%D1%82%D0%B5%D0%BC%D0%B0-%D1%83%D0%BF%D1%80%D0%B0%D0%B2%D0%BB%D0%B5%D0%BD%D0%B8%D1%8F-%D0%B4%D0%B2%D0%B8%D0%B3%D0%B0%D1%82%D0%B5%D0%BB%D0%B5%D0%BC-4HK1), [isuzumex.com.mx 67](https://www.isuzumex.com.mx/socioComercial/Forward/Sistema%20de%20Control%20del%20Motor%20Jon1%20-%20copia.pdf#page=44), [isuzutruckservice.com 68](https://www.isuzutruckservice.com/store.php?category=11), [rmi.isuzu.co.jp 69](https://rmi.isuzu.co.jp/introduction), [prd1.isuzu.com.au 70](https://prd1.isuzu.com.au/media/hbpbd2bk/iszs1861_fleet_brochure_nov23_update_web_spreads-1.pdf#page=24), [charm.li 71](https://charm.li/Isuzu/2012/NPR-HD%20L4-5.2L%20DSL%20Turbo%20%284HK1%29/Repair%20and%20Diagnosis/Powertrain%20Management/Emission%20Control%20Systems/Diesel%20Emissions%20Fluid%20%28DEF%29%20System/Testing%20and%20Inspection/Symptom%20Related%20Diagnostic%20Procedures/Scan%20Tool%20Does%20Not%20Communicate%20With%20CAN%20Device/), [isuzutruckservice.com 72](https://www.isuzutruckservice.com/pdf/BodyBuilder/2026/26BBG_Sec15%20N-Series%20Diesel%20Cab%20Chassis%20Electrical%2017-JUNE-2025.pdf#page=35)
- Справка · 100P, 600P, 700P, CYZ, EXY, FRD, FRR, FSD, FSS, FTS, FVD, FVL, FVY, FVZ, FX series, FXD, FXL, FXR, FXY, FXZ, FY series, FYH, FYJ, FYX, GX series, GXD, Giga, N35.120, NHR, NLS, NNR. [m.qinglingisuzu.com 73](https://m.qinglingisuzu.com/news/what-s-the-difference-between-100p-600p-and-51373615.html), [isuzu-ekb.ru 74](https://isuzu-ekb.ru/models/giga/isuzu-giga-33.0-64.html), [isuzu-petersburg.ru 75](https://www.isuzu-petersburg.ru/assets/files/trucks/giga.pdf#page=12), [isuzu.com.au 76](https://www.isuzu.com.au/Media/Isuzu_Files/Spec_Sheets/Current_spec_sheets/GIGA%20EXY%20240-460_ARK1409_v03.pdf#page=2), [isuzu.com.au 77](https://www.isuzu.com.au/media/013pwhhv/iszs1757_fx_series_brochure_nav_update_sep23_spreads_web.pdf#page=6), [isuzu.com.au 78](https://www.isuzu.com.au/media/xfunzzz0/iszs1757_fy_series_brochure_nav_update_sep23_spreads_web.pdf#page=7), [isuzu.com.au 79](https://www.isuzu.com.au/Media/Isuzu_Files/Spec_Sheets/Current_spec_sheets/FYH_FYJ%20300-350%208x4_ARK1404_v02.pdf#page=2), [isuzu.com.au 80](https://www.isuzu.com.au/Media/Isuzu_Files/Spec_Sheets/Current_spec_sheets/GXD%20165-350_ARK1403_v01.pdf#page=2), [isuzu.co.jp 81](https://www.isuzu.co.jp/world/newsroom/assets/pdf/20151028_01.pdf#page=1), [isuzutruck.co.uk 82](https://www.isuzutruck.co.uk/products/n35120-sa-chassis-cab/)

**JAC**

- Проверка по схеме · N120, N721, N75, N80, N90. [bazaotts.ru 83](https://bazaotts.ru/download-pdf/ts-ru-e-kz-ab58-00467-r5#page=1), [jacrus.ru 84](https://jacrus.ru/articles/561), [jacrus.ru 85](https://jacrus.ru/news/4283), [pro-scan.ru 86](https://pro-scan.ru/wa-data/public/site/files/%D0%A1%D0%BF%D0%B5%D1%86%D0%B8%D1%84%D0%B8%D0%BA%D0%B0%D1%86%D0%B8%D1%8F.pdf#page=12), [jacrus.ru 87](https://jacrus.ru/news/4274), [jacrus.ru 88](https://jacrus.ru/news/4288), [jac-am.ru 89](https://jac-am.ru/news/5076)
- Справка · HFC1035K, N series, N120X, N200, N56, N90X. [scribd.com 90](https://www.scribd.com/document/709942543/Truckmanualshub-com-JAC-HFC1035K-D8171-Workshop-Manual), [jaltest.com 91](https://www.jaltest.com/en/coverage/17/1/368/9403/kamioni/jac/models/), [jacrus.ru 92](https://jacrus.ru/news/1475), [jac-ptc.ru 93](https://jac-ptc.ru/news/7143), [jacrus.ru 94](https://jacrus.ru/jac-n200), [st-spares.ru 95](https://st-spares.ru/image/catalog/Remont/jac/rukovodstvopoeksplataciijacn56.pdf#page=594), [st-spares.ru 96](https://st-spares.ru/image/catalog/Remont/jac/rukovodstvopoeksplataciijacn56.pdf#page=651)

**JMC**

- Справка · Carrying, Carrying Plus, N720. [jmcg-global.com 97](https://www.jmcg-global.com/jmc_show/6.html), [jmcsouthafrica.co.za 98](https://jmcsouthafrica.co.za/assets/warranty/Carrying_Plus_User_Manual.pdf#page=4), [xtooltech.com 99](https://www.xtooltech.com/official/pack_pdf/PD_JMC/PD_JMC_V21_60_CN.pdf#page=56)

**Kenworth**

- Справка · C509, K220, T909. [kenworth.com.au 100](https://www.kenworth.com.au/wp-content/uploads/dlm_uploads/2026/04/Kenworth-C509-Specifications-2026.pdf#page=2), [kenworth.com.au 101](https://www.kenworth.com.au/wp-content/uploads/dlm_uploads/2026/04/Kenworth-T909-Specifications-2026.pdf#page=2), [kenworth.com.au 102](https://www.kenworth.com.au/wp-content/uploads/dlm_uploads/2026/04/Kenworth-K220-Specifications-2026.pdf#page=2)

**Mack**

- Проверка по схеме · MD. [macktrucks.com 103](https://www.macktrucks.com/media/files/body-builder/2025/md-section-3-vecu5-9-25.pdf#page=41), [macktrucks.com 104](https://www.macktrucks.com/powertrain/engines/cummins-b67)

**Mercedes-Benz**

- Справка · Actros 4, Actros 5, Antos, Arocs. [jaltest.com 105](https://www.jaltest.com/en/coverage/1/4/2569/truck/mercedes-benz/actros-4-wdb963/), [manualslib.de 106](https://www.manualslib.de/manual/104014/Mercedes-Benz-963.html?page=487), [pdfcoffee.com 107](https://pdfcoffee.com/actros-model-963-pdf-free.html), [emdi.app 108](https://emdi.app/en/documents/pe5422w2001sta), [emdi.app 109](https://emdi.app/en/documents/pe5422w2001f), [scribd.com 110](https://www.scribd.com/document/671701338/014-SI-TE-CGW-Description-Wiring-Gen-5)

**Mitsubishi Fuso**

- Проверка по схеме · Canter 3C13, Canter 3C15, Canter 3S13, Canter 3S15. [fuso-trucks.com 111](https://www.fuso-trucks.com/wp-content/uploads/sites/2/2022/08/210804_TheNewCanter_Broschure_EN-1.pdf#page=8), [fuso-trucks.com 112](https://www.fuso-trucks.com/wp-content/uploads/sites/2/2023/02/TD_Canter_2022_EN_220909.pdf#page=14), [unece.org 113](https://unece.org/fileadmin/DAM/trans/main/wp29/wp29regs/R049r5am2e.pdf#page=9), [fuso-trucks.com 114](https://www.fuso-trucks.com/wp-content/uploads/sites/2/2024/10/EN_CANTER_35T_TECHNICAL-DATA-SHEETS.pdf#page=22)

**SITRAK**

- Проверка по схеме · C7H Nano+TFT. [voyager-77.ru 115](https://voyager-77.ru/wp-content/uploads/2024/01/Sitrak-C7H.-%D0%AD%D0%BB%D0%B5%D0%BA%D1%82%D1%80%D0%B8%D1%87%D0%B5%D1%81%D0%BA%D0%B0%D1%8F-%D1%81%D1%85%D0%B5%D0%BC%D0%B0-c-VCU.pdf#page=10), [manualmachine.com 116](https://manualmachine.com/sinotruk/c7h/28646993-service-manual/), [disk.yandex.ru 117](https://disk.yandex.ru/i/27rkhNiLM-adFQ), [disk.yandex.ru 118](https://disk.yandex.ru/i/BQIPTYBirScIgQ), [disk.yandex.ru 119](https://disk.yandex.ru/i/eILKFH-sySOInw)
- Справка · C7H ZZ3316V306ME, C7H ZZ3406V365ME, C7H ZZ3486V307ME, C7H ZZ4256V364HE. [t-tr.ru 120](https://t-tr.ru/catalog/seriynaya-tekhnika/samosvaly/samosvaly-sitrak/), [hyundai-tmu.ru 121](https://hyundai-tmu.ru/upload/iblock/e88/0uxd72960ypcp9c33buzo5uevsx6gkt0.pdf#page=16)

**Shacman**

- Справка · H3000. [shacman.su 122](https://shacman.su/kakie-dvigateli-ispolzuyutsya-v-gruzovikah-shacman/)

**Ud**

- Справка · Croner, Quon. [udtrucks.com 123](https://www.udtrucks.com/sites/default/files/2022-12/Croner%20Brochure_Nov11th2021_FINAL.pdf#page=22), [udtrucks.com 124](https://www.udtrucks.com/sites/default/files/2022-12/Croner%20Brochure_Nov11th2021_FINAL.pdf#page=10), [jaltest.com 125](https://www.jaltest.com/en/coverage/21/1/377/10019/%D0%BA%D0%B0%D0%BC%D0%B8%D0%BE%D0%BD/ud-trucks/quon-euro-6/)

**Volkswagen**

- Справка · Meteor. [blog.anchietapecas.com.br 126](https://blog.anchietapecas.com.br/pecas-caminhao-volkswagen-constellation-delivery/)

**Volvo**

- Справка · FM4. [scribd.com 127](https://www.scribd.com/document/677734503/89421116-Wiring-Diagram-FM-4)

**Zil**

- Справка · 5301 Бычок. [abit.spb.ru 128](https://www.abit.spb.ru/diagnostics/askan-10/diagnosticheskie-pakety/)

**Валдай**

- Справка · 12, 18, 8, NEXT. [johntruck.ru 129](https://www.johntruck.ru/valdai/), [bronnicy.mactak-m.ru 130](https://bronnicy.mactak-m.ru/catalog/diagnosticheskoe-oborudovanie/avtoskanery/skanery-dlya-gruzovykh-a-m/komplekty-ackan-10-dlya-gruzovykh/programmnyy-modul-abit-pm-gaz-g21/)

**ГАЗ**

- Проверка по схеме · 2705, 3302, 33106, Валдай, Валдай NEXT. [auto.kombat.com.ua 131](https://auto.kombat.com.ua/avtomobili-gazel-biznes-diesel-gaz-3302-gaz-2705-gaz-3221-dizelnymi-dvigatelyami-cummins-isf2-8s3129t-evro-3-cummins-isf2-8s4129r-evro-4-cummins-isf2-8s5129r-evro-5-harakteristiki/), [multitronics.ru 132](https://www.multitronics.ru/info/protocols/), [scanmatik.ru 133](https://scanmatik.ru/support/faq/), [xn--90abj1cm2d.xn--p1ai 134](https://xn--90abj1cm2d.xn--p1ai/tehnika/gruzoviki/gaz/), [gaz-3110.ru 135](https://gaz-3110.ru/pdf/avtomobili_semeistva_valdai_cummins_turbo_diesel_rukovodstvo.pdf), [gazelleclub.ru 136](https://www.gazelleclub.ru/docs/elektroshemy/valdai/shema-dvigatela-valdai-cummins.html), [jaltest.com 137](https://www.jaltest.com/en/coverage/1/199/TRUCK/gaz/)
- Справка · 33081, 33104, Валдай 8, ГАЗель NN, Соболь NN, Соболь Бизнес. [gaz66avto.ru 138](https://gaz66avto.ru/data/documents/Rukovodstvo-po-ekspluatacii-GAZ-33081.pdf#page=3), [mazcom.ru 139](https://mazcom.ru/upload/iblock/1e3/1e34914a5b08f1119dce748fad96ef15.pdf#page=100), [dolparts.ru 140](https://dolparts.ru/catalogue/gruppi/avtozapchasti/gaz/cobolnn/?type_id=4359), [sobolnnclub.ru 141](https://www.sobolnnclub.ru/sites/default/files/docs/%D0%90%D0%BC_GAZelle_NN_bort.pdf#page=13), [sobolnnclub.ru 142](https://www.sobolnnclub.ru/sites/default/files/docs/%D0%90%D0%BC_GAZelle_NN_furgon.pdf#page=13)

**КамАЗ**

- Проверка по схеме · 65208, 65209, Компас 12, Компас 9. [cdn.vestikamaza.ru 143](https://cdn.vestikamaza.ru/uploads/vestikamaza/filebox/item/file/588/853a66d13cc9a422eab084f9ec56bbf3.pdf#page=12), [ru.kamaz.az 144](https://ru.kamaz.az/%D0%BF%D1%80%D0%BE%D0%B4%D1%83%D0%BA%D1%86%D0%B8%D1%8F/%D1%81%D0%B5%D0%B4%D0%B5%D0%BB%D1%8C%D0%BD%D1%8B%D0%B5-%D1%82%D1%8F%D0%B3%D0%B0%D1%87%D0%B8/item/79-kamaz-65209-001-87-s5.html?ic=1), [scanmatik.ru 145](https://www.scanmatik.ru/downloads/Scanmatik2.pdf#page=75), [autogeriko.com 146](https://autogeriko.com/kamaz--mercedes----5490----------.html), [ru.scribd.com 147](https://ru.scribd.com/document/453172773/skhemy-elektrooborudovanie-diagnostika-kamaz-5490), [trucksvostok.ru 148](https://trucksvostok.ru/upload/kamaz_compass.pdf#page=2), [manualmachine.com 149](https://manualmachine.com/камаз/компас9/28702375-user-manual/)
- Справка · 53215, 53229, 5325, 5460, 54901, 54902, 55111, 6460, 6595, 65951, 65952, К4, К5, Компас 6. [specneftemash.ru 150](https://specneftemash.ru/f/dvigateli_kamaz_01102017.pdf#page=2), [kamaz.kz 151](https://kamaz.kz/avto/shassi/5325/5325.pdf#page=1), [abit.spb.ru 152](https://abit.spb.ru/diagnostics/askan-10/diagnosticheskie-pakety/), [k5.kamaz.ru 153](https://k5.kamaz.ru/54902), [liebherr.com 154](https://www.liebherr.com/shared/media/corporate/news/news-2018/01/16/liebherr-diesel-engines-for-kamaz.pdf), [eurospeckam.ru 155](https://eurospeckam.ru/files/elektricheskaya-skhema-KAMAZ-54901.pdf#page=8), [eurospeckam.ru 156](https://eurospeckam.ru/files/elektricheskaya-skhema-KAMAZ-54901.pdf#page=4), [ru.scribd.com 157](https://ru.scribd.com/document/1008243749/Elektricheskaya-Skhema-KAMAZ-54901), [abit.spb.ru 158](https://abit.spb.ru/files/m240_J1939.pdf), [scanmatik.ru 159](https://www.scanmatik.ru/downloads/Scanmatik2.pdf#page=80), [ru.scribd.com 160](https://ru.scribd.com/document/902756888/k5-Руководство-Поиск-Неисправностей), [kamaz.ru 161](https://kamaz.ru/catalog/models/kombinirovannye-dorozhnye-mashiny/kamaz-6595/), [kamaz.ru 162](https://kamaz.ru/catalog/models/samosvaly/kamaz-65951-ca1jd/), [kamaz.ru 163](https://kamaz.ru/catalog/models/samosvaly/kamaz-65952-66rn8/), [compasstrucks.ru 164](https://compasstrucks.ru/product/compass-6/)

**МАЗ**

- Проверка по схеме · 4371W1. [izh-maz.ru 165](https://izh-maz.ru/data/documents/4371W1.pdf#page=4), [samara-stavr.ru 166](https://samara-stavr.ru/img/editor/flash/%D0%98%D0%BD%D1%81%D1%82%D1%80%D1%83%D0%BA%D1%86%D0%B8%D1%8F%20%D0%BF%D0%BE%20%D1%8D%D0%BA%D1%81%D0%BF%D0%BB%D1%83%D0%B0%D1%82%D0%B0%D1%86%D0%B8%D0%B8%20%D0%A1%D0%BA%D0%B0%D0%BD%D0%BC%D0%B0%D1%82%D0%B8%D0%BA%202.pdf#page=77), [izh-maz.ru 167](https://izh-maz.ru/data/documents/4371W1.pdf#page=33), [izh-maz.ru 168](https://izh-maz.ru/data/documents/4371W1.pdf#page=54), [yug.maz-rus.com 169](https://yug.maz-rus.com/upload/iblock/9d8/9drrjezvllaa8bcq999sbdaent39nuwu.pdf#page=1)
- Справка · 4370, 4371W2, 4570, 4571, 5440, 5440A, 5440C, 5440M, 5440С9, 6312A, 6430, 6430A, 6430E, 6430С9. [hpt.su 170](https://hpt.su/documents/otts/%D1%80%D0%BE%D1%81%D1%81-by.%D0%BC%D1%8220.%D0%B502470.%D0%BF1.html), [yug.maz-rus.com 171](https://yug.maz-rus.com/upload/iblock/153/z0p4z73fjbdmx5rr4cp788l2w0qo6sni.pdf#page=1), [maz.ru 172](https://maz.ru/upload/iblock/1dc/Каталог_Тягачи_МАЗ.pdf#page=5), [scanmatik.ru 173](https://www.scanmatik.ru/downloads/Scanmatik2.pdf#page=83), [ru.scribd.com 174](https://ru.scribd.com/document/915283307/YAMZ-5340-3902250-IS-04-02-2022YAMZ-5340-发动机手册), [yug.maz-rus.com 175](https://yug.maz-rus.com/upload/iblock/39e/eehccyx296fe2lfg7b487k9xx6bw5ueu.pdf#page=1), [yug.maz-rus.com 176](https://yug.maz-rus.com/upload/iblock/7ca/srxju43mulaxslvnod23g3kpanqi5efb.pdf), [mazcom.ru 177](https://mazcom.ru/upload/iblock/dd5/dd5ec46bb263fbadb0cb1f261dd3393e.pdf#page=1), [yarmotor.com 178](https://yarmotor.com/files/manual%20yamz-6581.pdf#page=73), [maz.ru 179](https://maz.ru/catalog/cargo/sedelnye-tjagachi/4x2/tyagachi-maz-5440m9/sedelnyy-tyagach-maz-5440m9-evro-6/), [maz.ru 180](https://maz.ru/upload/iblock/1dc/%D0%9A%D0%B0%D1%82%D0%B0%D0%BB%D0%BE%D0%B3_%D0%A2%D1%8F%D0%B3%D0%B0%D1%87%D0%B8_%D0%9C%D0%90%D0%97.pdf#page=5), [maz.ru 181](https://maz.ru/upload/iblock/1dc/Каталог_Тягачи_МАЗ.pdf#page=7), [maz.ru 182](https://maz.ru/upload/iblock/1dc/Каталог_Тягачи_МАЗ.pdf#page=8), [yug.maz-rus.com 183](https://yug.maz-rus.com/upload/iblock/e2b/fv8obi08e7tekz31pi2dacqr9krz00om.pdf#page=1), [yug.maz-rus.com 184](https://yug.maz-rus.com/upload/iblock/de6/65xl118fzszy3ij4o3lkrjrcim3y5sm0.pdf#page=1), [maz.ru 185](https://www.maz.ru/catalog/cargo/sedelnye-tjagachi/6%D1%854/maz-6430e9/sedelnyy-tyagach-maz-6430e9-520-020/)

**УАЗ**

- Справка · 3303, 3741, 39094, Карго, Профи. [scanmatik.ru 186](https://scanmatik.ru/applicability/scanmatik2/UAZ_2.pdf#page=1)

**Урал**

- Проверка по схеме · 44202 Next, 5557 Next. [shop.uralaz.ru 187](https://shop.uralaz.ru/upload/iblock/206/8rdllnfd5nirsqqcfghn5q249yl1tmxv.pdf#page=40), [uralaz.ru 188](https://uralaz.ru/models/ural-next/ural-next-tyagach/), [vk-sto.by 189](https://www.vk-sto.by/DOC/MAZ/instr_diag_yamz5340-536.pdf#page=9), [kmu.td-tall.ru 190](https://kmu.td-tall.ru/catalog/lesovozy/lesovoz-ural-next-5557-72-s-kmu-vm10l74), [exxon-group.com 191](https://exxon-group.com/product/peredvizhnaya-masterskaya-na-shassi-ural-next-5557-6152-72e5-6x6/), [shop.uralaz.ru 192](https://shop.uralaz.ru/upload/iblock/5bd/5bddf8c47682eb5fb2d31eb96bb05b83.pdf#page=7)
- Справка · 6370, С35510. [shop.uralaz.ru 193](https://shop.uralaz.ru/upload/iblock/6e9/b432u4c59sjonh2zpl02glflwsrdr3p1.pdf#page=34), [shop.uralaz.ru 194](https://shop.uralaz.ru/upload/iblock/d28/t12ufikrhoybdzm03krcmcsfgqferksw.pdf#page=21)

</details>

### Mini · одна сеть по схеме шасси (#447)

В «Диагностика» → «Автоматический поиск» мастер может открыть «Грузовик по схеме шасси». Здесь сеть выбирают вручную. Mini показывает точное исполнение и только один канал CDP+ на один опрос. Без схемы шасси, точного двигателя, распиновки и скорости опрос следует отменить. Настройка машины, очистка кодов и перебор пар не предусмотрены.

- `MiniVerifiedNetworkChoice` формирует отдельный список. На втором этапе он содержит 130 обозначений по 15 маркам, включая 40 позиций, для которых общего однозначного плана в обычном меню не было. Выбор года ограничивает меню. Он не подтверждает комплектацию или год выпуска конкретного ЭБУ.
- `MiniDriverDialog` запрашивает проверку сети и питания. При изменении плана, готовности, доступа мастера или адаптера подтверждения сбрасываются. `AutocomHome.beginDriver` проверяет доступ перед запуском. `MiniDriverPlan.current` заново строит вариант, включая год, марку, подтверждаемую скорость и кабель. Отдельный этап по другой сети запрещён.
- `MiniFieldNetwork.events` сохраняет модель, год, группу оборудования, выбранный канал и событие `J1939_DIAGRAM_CONFIRMED`. Это отметка мастера. Для подтверждения чтения нужны ответы блоков. Используется обычный `MiniDriverSearch` → `SppProbe` с одним каналом J1939. DM1, DM2 и идентификация выполняются по действующим условиям драйвера. Нет ответа, неполное сообщение и пустая таблица учитываются раздельно.
- Проверка `MiniVerifiedNetworkChoiceTest` проходит весь новый список, проверяет доступ, одиночный канал, журнал, подмену исполнения и граничные годы. Для проверки на машине сопоставить SA и оба результата с контрольным прибором на той же сети. При обрыве связи сохранить журнал. Испытания с физическим CDP+ не проводились.

| Машины | Документ и ограничение |
|---|---|
| МАЗ | [Каталог самосвалов](https://maz.ru/upload/medialibrary/Самосвалы%20МАЗ_ГЛАВМАЗТОРГ.pdf), таблицы 5550С3, 5550С5 и 6501С5, даёт 16 полных индексов с ЯМЗ-53623.10 и 53603.10. Для новых вариантов окно с 2021 г. [ЯМЗ-530, раздел 1.3](https://www.vk-sto.by/DOC/MAZ/instr_diag_yamz5340-536.pdf#page=9) и [Сканматик, раздел 6.7](https://car-tool.ru/upload/iblock/635/Scanmatik2.pdf#page=80) описывают семейство и вариант OBD-16. Нужна проверка сервисной линии конкретного шасси. |
| Урал | [Заводская таблица, с. 5–6](https://shop.uralaz.ru/upload/iblock/5bd/5bddf8c47682eb5fb2d31eb96bb05b83.pdf#page=5), строки 19–21, 31–33, 41–43, 52–54 для 55571, 43203 и 43204 с ЯМЗ-53622-10. Те же условия проверки кабеля ЯМЗ, окно с 2016 г. Исключены машины с ЯМЗ-65654 и вахтовые автобусы. |
| ГАЗ | [ГАЗель Бизнес, Cummins ISF2.8s3129T](https://www.multitronics.ru/company/news/2011/111/) с 2011 г. [Протоколы и схема](https://www.multitronics.ru/info/protocols/), [ГАЗель NEXT](https://gazel-rukovodstvo.ru/next/g111.html), [Сканматик, §6.3](https://www.scanmatik.ru/downloads/Scanmatik2.pdf#page=74). При двух колодках проверяется назначение именно моторной. Условия установки стороннего бортового компьютера не распространяются на CDP+. |
| XCMG | Для Hanvan G5, G7, G9 с 2017 г. только самосвал Weichai EDC17 по [учебным материалам, слайды 3 и 27](https://www.slideshare.net/slideshow/engine-electronic-control-system-dump-truck-hanvan-xcmg-pptx/283658629). CAN0, K54/K76. Требуется схема именно этого исполнения. 1/9 исключены. |
| Shacman | [История марки](https://www.shacman.com/about/our-story) ограничивает нижнюю границу меню F3000, X5000, X6000. В обычном меню X5000 только с 2019 г. Для [F3000](https://manualzz.com/doc/6114557/shaanxi-f3000-series-vehicle-type-operating-manual) с ISM и существующих X3000 2023 г. мастер отдельно подтверждает переходник. Для [X6000, слайд 5](https://shacmanafrica.co.za/wp-content/uploads/2025/02/1.X6000-Basic-Electrical-Harness-positions.pdf#page=5) предлагается только Cummins 2/10 при 250 кбит/с через проверенный переходник. Документ не устанавливает полярность и поддержку DM1 на каждом автомобиле. |
| Freightliner | [Начало выпуска Cascadia](https://www.daimlertruck.com/en/newsroom/pressrelease/daimler-trucks-freightliner-celebrates-milestone-of-1-million-cascadia-52684419), [TS 1033683, с. 1 и 8](https://static.nhtsa.gov/odi/tsbs/2018/MC-10151506-9999.pdf#page=8). Окно 2007–2018, только прежняя архитектура. На C/D возможны J1939 Open и H1939. |
| International | [IK0800351, с. 2](https://static.nhtsa.gov/odi/tsbs/2019/MC-10162034-0001.pdf#page=2), [IK0800080](https://static.nhtsa.gov/odi/tsbs/2017/MC-10130822-9999.pdf), [IK0800445](https://static.nhtsa.gov/odi/tsbs/2017/MC-10130827-9999.pdf). Чёрная 0508051 на ProStar, WorkStar и DuraStar, окно 2008–2019. Зелёная 0508095/96/97 с 2017 г. по точному коду. Условия двухканального переходника сохранены. Выбирают C/D или H/J. |

#### Расширение выбора по схеме и ответы блоков

Второй этап #2367 добавляет 67 обозначений, из них 46 взяты из прежнего каталога без плана и 21 добавлено в меню мастера. Для 36 из 46 ранее была справка по точному названию. Из 134 таких позиций остаются 98. У количества пунктов меню и количества автомобилей разные единицы измерения. В частности, CF 85 и CF85 ведут к одному исполнению.

В `MiniChassisServiceLines` год задаёт окно поиска, включая годы из документов и годы, когда возможно совпадение комплектации. Он не подтверждает выпуск или наличие диагностической сети. Пара в схеме, поддержка блока сторонним тестером и доступность DM1/DM2 через CDP+ проверяются раздельно. Если на разъёме не подтверждены сервис J1939-73 и скорость, опрос отменяют. Даже при единственной скорости нет автоматического запуска. При двух скоростях мастер выбирает ровно одну по документации. Служебные теги инициализации действующего транспорта не менялись.

После остановки опроса по схеме откройте «Какие блоки ответили». Показаны только ответы текущего сеанса на выбранном канале, адреса SA в шестнадцатеричном виде и отдельные статусы DM1/DM2. Адрес подсказывает возможное назначение блока. Неполные списки, отказ, одна идентификация и отсутствие ответов не приравниваются к отсутствию ошибок.

| Марка | Исполнение и границы доказательства |
|---|---|
| DAF | [BBI 2012, §12.34](https://www.dafbbi.com/-/media/files/bbi/euro-3-5/bodybuilder-guidelines/nl/bbg201222nl.pdf#page=418) и [вторая таблица A100](https://www.dafbbi.com/-/media/files/bbi/euro-3-5/bodybuilder-guidelines/nl/bbg201222nl.pdf#page=419). LF45/55 и CF65 через D358L, CF75/85 и XF105 через D358. Провод 3783 H6 и 3782 L14. Скорость 250 из описания архитектуры требует проверки на A100. Окно 2008–2012, только Евро-4/5. Отдельная K-линия EBS не даёт разрешения на опрос EBS. |
| Tatra | [Руководство Phoenix, §13.23](https://www.lesy.sk/files/OZLT/manual-ku-nadstavbe-tatra.pdf#page=116). Только гражданский MX DMCI с VIC-3 и A100, 2012–2014. Наличие телематики не подтверждает доступ к спискам. |
| МАЗ | [Руководство для В7/В9, табл. 1.1–1.10 и рис. 3.2.1](https://delzap.ru/netcat_files/userfiles/6430V7_6430V9_5440V3_5440V5.pdf#page=31), [дополнение 6501](https://mig-kama.ru/up/maz/19_6501b9.pdf#page=2). Для 5340, 5440, 6312, 6430, 6501 с В7 требуется ЯМЗ-6511, с В9 ЯМЗ-651. Только Bosch EDC7 с отдельным подтверждением диагностического J1939. Окно с 2013 г. [Сканматик, §6.7.1](https://www.scanmatik.ru/downloads/Scanmatik2.pdf#page=79) различает три типа колодок. Весь новый набор МАЗ ограничен OBD-16 6H/14L. |
| МАЗ | [Тягачи 5440С5, таблица с. 5](https://maz.ru/upload/iblock/1dc/Каталог_Тягачи_МАЗ.pdf#page=5), [шасси 5340С5](https://mazcentr.ru/catalogue/shassi/kolesnaya-formula-4x2/maz-5340s5/), [6312С5-8525-012](https://maz.ru/catalog/cargo/shassi/shassi-6x4/maz-6312c5/shassi-maz-6312c5-8525-012/). ЯМЗ-53603, с 2021 г. Не переносить на 5440С9. |
| МАЗ | [АБИТ, сообщения М240, с. 14–15](https://abit.spb.ru/files/m240_J1939.pdf#page=14), [диагностика М240](https://abit.spb.ru/diagnostics/askan-10/diagnosticheskie-pakety/), [ЯМЗ-6585, §2.19](https://din76.ru/upload/medialibrary/8a3/rukovodstvo_po_remontu_dvigateley_yamz_6565_6585.pdf#page=57). DM1 65226 и DM2 65227 указаны для семейства. По шильдику и документам сверить М240, точный мотор и шасси [5516Х5-481-000](https://www.mazbus.ru/samosval_maz_5516x5-481-000.html), [5516Х5-480-050](https://hyundai-hta.kz/ru/samosval-maz-5516h5-480-050/), [6317X5](https://maz.uag.ru/content/pages/шасси?p=2), [6425Х9-450 или 6517Х9](https://yarmz76.ru/catalog/dvigateli1/dvigateli-yamz/yamz-658/dvigatel-yamz-6585/). Окно с 2014 г. |
| КамАЗ | [К5 Р6 в перечне Сканматик](https://scanmatik.ru/applicability/scanmatik2/KamAZ_2.pdf#page=1) и [примечания АБИТ к v4.08 и v4.09](https://abit.spb.ru/diagnostics/askan-10/diagnosticheskie-pakety/). М240 Р6 UDS 250 и модули М240 J1939 указаны отдельно. Не переносить маршрут МАЗ на 54901, 54902 или всю серию К5. Эта проверка не добавляет запуск для КамАЗа. |
| ГАЗ | [ОТТС семейств 3309 и 3308](https://hpt.su/documents/otts/тс-ru-e-ru.мт02.00494.р3и1.html), [ЯМЗ-53443, табл. 1](https://ds-yar.ru/store/docs/ymz/ЯМЗ%2053443.3902150-20%20РЭ.pdf#page=3), [ГАЗон NEXT City C41R33-000010 7DA](https://www.orenb-gov.ru/doc/85418), [ЯМЗ-530, диагностический разъём](https://www.vk-sto.by/DOC/MAZ/instr_diag_yamz5340-536.pdf#page=9). Окна 2017–2019 и 2020. Только подтверждённый ЯМЗ-53443 и 16-контактный разъём. |
| SITRAK | [Чертёж 712-99192-1322 от 17.12.2020, лист 9](https://krutilvertel.com/pdf/demo/motorist/wiring-diagrams-sitrak-c7h-demo.pdf#page=3), [учебное руководство, §1.2.1](https://manualmachine.com/sinotruk/c7h/28646993-service-manual/), [различия версий](https://www.sat93.ru/index.php?id=498&page=showarticle.php). Только C7H Full Engine/NANOBCU без VCU, окно 2020–2021. На оригинале листа XOBD 11 KC, 12 KD, отдельно 6 KA и 14 KB. P-CAN J1939 250. D-CAN UDS исключена. Профиль 2022 с VCU в обычном меню сохранён. |
| Foton | [Руководство BJ1099, схема 61-150](https://online.flipbuilder.com/smqd/efvs/files/basic-html/page1940.html), [вариант Новой Зеландии 2017](https://autotalk.co.nz/foton-relaunches-aumark-trucks-zealand/). Только C10 H6/L14, ISF 3.8. Не переносить данные FCAR о Perkins или Auman на Cummins. Нужна отдельная проверка J1939-73 для конкретной машины. |
| Avia | [D60](https://www.jaltest.com/en/coverage/1/46/474/lkw/avia/d60/), [D75](https://www.jaltest.com/en/coverage/1/46/473/truck/avia/d75/), [D90](https://www.jaltest.com/en/coverage/1/46/471/kamioni/avia/d90-euro-4/), [D100](https://www.jaltest.com/en/coverage/1/46/477/truck/avia/d100/), [D120](https://www.jaltest.com/en/coverage/1/46/475/truck/avia/d120-euro-4/). Списки Jaltest различают ISB J1939 и J1708. [Руководство D120, с. 17](https://sd652bdd95dd972a2.jimcontent.com/download/version/1645547535/module/11650870872/name/Avia%20D120%20Truck%20Owner%27s%20Manual%20PDF.pdf#page=17), [кабель Avia Cummins](https://diagnostikavozu.cz/domu/kabel-na-nakladni-vozidla-9pin-line-j1939-cummins-avia-deutsch-9pin-330.html). Только Евро-4 с подтверждённой моторной Type I C/D 250, окно 2007–2010. |
| Caterpillar | [UENR1838, рисунок 89](https://www.scribd.com/document/964758020/UENR1838-CT660-Truck-Electrical-System). Порт 1386, CT660, C/D, 250, окно 2012–2016. Диагностика отдельных систем требует штатного прибора. |
| Isuzu | [H-Series 2007](https://gm.saturn.team/Isuzu/Isuzu_H_Series/2007/87/60/6325/148101), [колодка 2008 LF6/LF8](https://gm.saturn.team/Isuzu/Isuzu_H_Series/2008/91/5/7107/164814). Отдельная колодка CAN C/D, не GMLAN. 250 только при подтверждённой Type I. К F/N неприменимо. |
| Western Star | [Руководство 1A-22, 1A-23](https://www.westernstartrucks.com/media/boyh1piv/chapter_1a-electrical_systems_rev_3-2b.pdf#page=22), [разъёмы Deutsch](https://www.opusivs.com/wp-content/uploads/2023/12/DrewLinQ_Industry_Connectors_Reference_OpusBranded.pdf#page=4). Основной порт 4700L/4800/4900/6900 до 2016 г. 250, затем 500. 4700 ENH отдельно с 2016. Окно 2012–2022, только прежние модели. Второй порт 250 и X-Series исключены. Четыре сочетания 2016 г. есть и в #2366. |

Проверка воспроизводится в `MiniVerifiedNetworkChoiceTest` и `MiniChassisServiceLinesTest`. Сверить с эталонным тестером на каждой подтверждаемой машине. Зафиксировать исполнение разъёма и переходника, отдельные списки по каждому SA и фактический результат закрытия сеанса.

Для исполнений с неизвестной скоростью варианты 250 и 500 кбит/с показывают возможности существующего адаптера. Ни один из них не выбран заранее. Переход на другую скорость после молчания ЭБУ не выполняется.

#### Третий этап · выбор способа чтения двигателя

Срез [42bb5d06](https://github.com/shipaka/traksos/commit/42bb5d069c9b7ff8edc868531f86c61cd07fb19e) содержал 1 801 обозначение без отдельного плана. В меню мастера добавлены 74 из них по 17 маркам. Среди них 17 из 98 с точной справкой. В этой ветке остаётся 1 727, в том числе 81 со справкой. В [#2366](https://github.com/shipaka/traksos/pull/2366) на срезе 0c1ee28e встречается ещё 186 из исходных обозначений по полному совпадению марки и модели. Ветки не объединены. Сходство названий, год меню и количество вариантов не измеряют охват реальных машин.

Мастер выбирает исполнение в «Грузовик по схеме шасси». В объединённом меню 204 обозначения, 28 марок, 1 603 сочетания с годами и 2 838 вариантов. За этап добавилось 441 сочетание и 692 варианта. Из 74 обозначений для 40 есть условный OBD двигателя, для 43 — условный J1939. На девяти IVECO есть оба варианта. Годы ограничивают поиск. Любой вариант требует заводской схемы и отдельного подтверждения сервиса именно на этой колодке. Без подтверждения не запускать.

- `MiniEngineDiagram.index` объединяет только отображение. Для двигателя обязателен классический OBD по ISO 15765-4 и ISO 15031-5 с прямым кабелем 6H/14L. `MiniObdCan` выполняет прежний поиск протокола и проверяет ответ 01 00, затем читает режимы 03 и 07. Для ECB и X13 из этой группы допускается только 250 кбит/с, при несовпадении списки не запрашиваются. Этот опрос не читает память ABS, не заменяет UDS или ISO 27145. Для MAN исключены 12-контактный X200 и показанные в омологации TGS/TGX Euro VI D конфигурации WWH-OBD. Для КамАЗ не задействованы 12/13, 2/10 и K-линии.
- `MiniChassisServiceLines` задаёт отдельные проверки J1939. Для 24 китайских обозначений требуется точное совпадение внутреннего рынка КНР, дизельного исполнения и подтверждение J1939-73 на 6/14. GB 17691-2018 разрешает также ISO 27145 через CAN либо TCP/IP. Заявленные 250 и 500 кбит/с — альтернативы, выбрать одну по схеме. Нельзя переносить на экспортные машины или использовать как основание для передачи по FMS.
- `MiniDriverPlan.current` заново проверяет точный автомобиль и единственный шаг. `AutocomHome` проверяет роль мастера при старте и в ходе опроса. Для OBD сохраняется штатный набор событий и полное выбранное исполнение в журнале. Переключения между протоколами после молчания нет. Новых команд адаптера нет.
- В `MiniEngineDiagramTest` проверяются все варианты, устаревшие и изменённые планы, границы годов и воспроизведение синтетических ответов. Для физической приёмки нужны CDP+, конкретное шасси и сравнение статусов с контрольным тестером. Нельзя считать молчание или ответ только на идентификацию отсутствием неисправностей.

Материалы по комплектациям и линиям ниже имеют разное назначение. Коммерческие каталоги позволяют сверить индексы и двигатели. Они не подтверждают разводку или доступ к диагностическим сообщениям. Для группы КАМАЗ-740.632 использованы конкретные листы шасси, поскольку в сводной легенде двигателя К6 встречается противоречивое написание индекса.

| Марка | Материалы для сверки |
|---|---|
| КамАЗ | [Таблица шасси и двигателей](https://kamaz.kz/files/avto/%D0%90%D0%B2%D1%82%D0%BE%D0%BC%D0%BE%D0%B1%D0%B8%D0%BB%D0%B8-%D0%B8-%D1%88%D0%B0%D1%81%D1%81%D0%B8-KAMAZ-%2816%D0%9C%D0%B1%29.pdf#page=3), [65201-43](https://kamaz.kz/files/avto/%D0%90%D0%B2%D1%82%D0%BE%D0%BC%D0%BE%D0%B1%D0%B8%D0%BB%D0%B8-%D0%B8-%D1%88%D0%B0%D1%81%D1%81%D0%B8-KAMAZ-%2816%D0%9C%D0%B1%29.pdf#page=66), [740.632](https://kamdvigatel.ru/modelnyj-ryad-i-primenyaemost-dvigatelej-kamaz/), [EDC7 UC31](https://www.jaltest.com/en/coverage/1/106/10838/TRUCK/kamaz/kamaz/), [5490 NEO](https://kamaz.kz/avto/tyagach/5490-neo/), [65206](https://kamaz.kz/avto/tyagach/65206/), [65207](https://kamaz.kz/avto/bortovoy/65207/), [6580](https://kamaz.kz/inform/spravochnik/6580/), [65801](https://kamaz.kz/inform/spravochnik/65801/), [65802, сверка по каталогу](https://carville.racing/catalogue/filtry-toplivnye/dizel/filtr-toplivnyy-dlya-avtomobiley-kamaz-5490-mercedes-axor-01-actros-03-om457-541-svv9991x/), [EOBD, контакты 6 и 14](https://ru.scribd.com/document/453172773/skhemy-elektrooborudovanie-diagnostika-kamaz-5490), [Сканматик §6.6](https://www.scanmatik.ru/downloads/Scanmatik2.pdf#page=79) |
| IVECO | [Директива 2005/78/EC, §6.8](https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX%3A32005L0078), [Eurocargo Tector](https://www.iveco.com/germany/iveco-entdecken/Pressebereich/Presseinformation/2006/IVECO-EURO-4--UND-EURO-5-MOTOREN-JETZT-AUCH-FuR-DEN-EUROCARGO), [ML120E18](https://www.iveco.com/russia/collections/technical_sheets/Documents/Eurocargo/Eurocargo%2012%20%D1%82.%20%D0%A8%D0%B0%D1%81%D1%81%D0%B8.pdf#page=2), [Eurocargo MY2008](https://www.scribd.com/presentation/533024646/08-PL-EuroCargo-2008-Elektyka), [Stralis](https://www.iveco.com/germany/iveco-entdecken/Pressebereich/Presseinformation/2006/IVECOSTRALISJAHRGANG2006), [BC2](https://pdfcoffee.com/iveco-stralis-bc2-circuit-diagrams-pdf-free.html), [Trakker](https://www.iveco.com/germany/iveco-entdecken/Pressebereich/Presseinformation/2006/IVECO), [ECB](https://www.scribd.com/document/831666831/E24-Trakker-Export-GB), [ECB2](https://es.scribd.com/document/564256461/MAGELYS-EURO-VI-EDC17CV41-Y-DENOX2-2) |
| MAN | [Директива 2005/78/EC, §6.8](https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX%3A32005L0078), [T106, с. 75–77](https://www.scribd.com/document/901941689/MAN-TGX-Electronic-Brake-System-EBS2-Wabco), [Установка X200](https://www.scribd.com/document/584059768/MAN-Instrumentation), [Двигатели](https://www.man.eu/content/dam/man/man-engines/doc/produkte/on-road/OnRoad-EN.pdf/_jcr_content/renditions/original./OnRoad-EN.pdf#page=8), [Ограничение ISO 27145](https://www.scribd.com/document/496152712/0b758fd8-4601-40e1-a0a1-760b53637b65) |
| Mercedes-Benz | [Директива 2005/78/EC, §6.8](https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX%3A32005L0078), [Atego 2, X13](https://www.scribd.com/document/1060703436/1511-3226-02-01-F-102), [Серии](https://www.jaltest.com/en/coverage/1/4/camion-diagnosis/mercedes-benz-diagnosis/) |
| International | [S08315, шасси](https://www.international.com/-/media/Project/TratonGroup/International/International/Vehicles/Resources/Tem-Body-Builder/Body-Resources-Media/CIRCUIT-DIAGRAMS-DOCUMENTS/s08315.pdf?rev=a51166265ced400e9de62905e0a30f27#page=31), [IK0800080, C/D и скорость](https://static.nhtsa.gov/odi/tsbs/2018/MC-10129124-9999.pdf#page=1) |
| Kenworth | [DriverTech, T300/T600](https://drivertech.atlassian.net/wiki/spaces/SU/pages/35129180/JBUS%2BTruckPC%2BInstallation%2BWiring%2Bby%2BTruck), [Type I, схема до 2016](https://www.kenworth.com/media/1gznmubb/kenworth-t680-t880-body-builder-manual-2017.pdf#page=174), [Индексы](https://www.jaltest.com/en/coverage/1/52/lkw/kenworth/) |
| Mack | [CH613](https://data.ntsb.gov/Docket/Document/docBLOB?FileExtension=pdf&FileName=8JR_Vehicle+Factors+Attachment+-+Mack+Invoice+and+Vehicle+Specifications_Redacted-Rel.pdf&ID=18499897#page=2), [V-MAC III, разъёмы](https://manuals-free.com/uploads/files/2021-10/1634316257_mack-vmac-iii-e7-etech-wiring-schematic-and-diagrams.pdf#page=2) |
| Volvo | [Правила ООН №49, 9B, доб. 6](https://unece.org/fileadmin/DAM/trans/main/wp29/wp29regs/R049r5am2e.pdf#page=9), [FMX, двигатели](https://www.volvotrucks.nl/nl-nl/trucks/models/volvo-fmx/specifications.html) |
| Renault Trucks | [Правила ООН №49, 9B, доб. 6](https://unece.org/fileadmin/DAM/trans/main/wp29/wp29regs/R049r5am2e.pdf#page=9), [DTI 5 и DTI 8](https://www.renault-trucks.com/en/distribution-range), [Euro VI D](https://www.renault-trucks.com/en/newsroom/press-releases/renault-trucks-d-2019-fuel-savings-7) |
| FAW | [GB 17691-2018, F.4.7.3](https://www.mee.gov.cn/ywgz/fgbz/bz/bzwb/dqhjbh/dqydywrwpfbz/201807/W020260430500008289846.pdf#page=189), [J6P](https://product.360che.com/chanpin/57b83b01180c1923009e05eb61566ff0.html), [J6L](https://product.360che.com/chanpin/2083195bbc56926c1599b707f1b8fffa.html), [J6M](https://product.360che.com/chanpin/1beb279353c681cbb63ed7d59762dfa6.html), [JH6](https://product.360che.com/m325/81485_index.html) |
| Dongfeng | [GB 17691-2018, F.4.7.3](https://www.mee.gov.cn/ywgz/fgbz/bz/bzwb/dqhjbh/dqydywrwpfbz/201807/W020260430500008289846.pdf#page=189), [GX, DFH4180](https://dealerm.360che.com/13175/price227178.html), [KX](https://product.360che.com/m370/92586_index.html), [KL](https://product.360che.com/m841/210420_index.html), [KC](https://product.360che.com/chanpin/d63b8148b189b582f82c963f6d042cca.html) |
| JAC | [GB 17691-2018, F.4.7.3](https://www.mee.gov.cn/ywgz/fgbz/bz/bzwb/dqhjbh/dqydywrwpfbz/201807/W020260430500008289846.pdf#page=189), [K5](https://www.yunshuren.com/product-88074.html), [K7](https://product.360che.com/m480/120045_index.html) |
| Chenglong | [GB 17691-2018, F.4.7.3](https://www.mee.gov.cn/ywgz/fgbz/bz/bzwb/dqhjbh/dqydywrwpfbz/201807/W020260430500008289846.pdf#page=189), [H7](https://product.360che.com/chanpin/dd3ea92ec15eee3e5813adee6931e04d.html) |
| Shacman | [GB 17691-2018, F.4.7.3](https://www.mee.gov.cn/ywgz/fgbz/bz/bzwb/dqhjbh/dqydywrwpfbz/201807/W020260430500008289846.pdf#page=189), [L3000](https://product.360che.com/img/c1_s64_b8_s6662_m116299_t0.html), [M3000](https://product.360che.com/m390/97526_index.html), [M3000S](https://product.360che.com/m488/122206_index.html) |
| SITRAK | [GB 17691-2018, F.4.7.3](https://www.mee.gov.cn/ywgz/fgbz/bz/bzwb/dqhjbh/dqydywrwpfbz/201807/W020260430500008289846.pdf#page=189), [C5H](https://www.yunshuren.com/range-cata-283-14.html), [C9H](https://product.360che.com/m635/158845_index.html) |
| HOWO | [GB 17691-2018, F.4.7.3](https://www.mee.gov.cn/ywgz/fgbz/bz/bzwb/dqhjbh/dqydywrwpfbz/201807/W020260430500008289846.pdf#page=189), [TH7](https://product.360che.com/chanpin/61ef33a8b028a0f28d3266787e2c109c.html), [T5G](https://product.360che.com/price/c8_s67_b1165_s3358.html), [TX7](https://product.360che.com/s40/10079_66_Price.html) |
| Foton | [GB 17691-2018, F.4.7.3](https://www.mee.gov.cn/ywgz/fgbz/bz/bzwb/dqhjbh/dqydywrwpfbz/201807/W020260430500008289846.pdf#page=189), [GTL](https://product.360che.com/m475/118969_index.html), [ETX](https://dealerm.360che.com/26959/price141870.html), [EST](https://product.360che.com/chanpin/deb289f0b9c81f2552d0c9c83b7a6d16-8.html), [Galaxy](https://www.chinatruck.org/product/s35_b105_t0_m0_e2_c0.html) |

### Mini · идентификаторы блоков J1939 (#447)

В «ЭБУ · разобрать запись» → J1939 открывается поиск по изготовителю NAME. Поддержаны название, десятичный код и HEX с префиксом 0x. Поиск по Volvo сохраняет несколько записей. Код 68 и 0x044 указывают на Scania. Название изготовителя контроллера само по себе не определяет марку грузовика, модель ЭБУ и совместимость с маршрутом.

В разборе J1939 и инвентаризации CAN к цифрам из PGN 60928 добавляется название изготовителя и функция. В импортированной записи подробности доступны по кнопке «Блоки, запросы и стоп-кадры J1939». Для снимков учитывается только ранее полученное NAME с тем же SA в этой записи, при конфликте привязка подавляется. Код функции отличается от адреса источника. Например, у тормозного контроллера функция 9 может передаваться с адреса 11. У функции 129 возможны разные значения в зависимости от отраслевой группы и системы.

В справочнике 1 648 назначенных кодов изготовителя из [CANboat v8.3.0](https://github.com/canboat/canboat/blob/f014e1fbb039a84b43e1830dd3921abd2a89d436/docs/canboat-j1939.json). Исключены 0, 64, 76 и 228. Коды относятся к разным отраслям. Число не характеризует покрытие машин. Источник и изменения указаны в assets/licenses/CANboat-NOTICE.txt. Из [SAE J1939 OCT2007, приложение B, таблицы B11 и B12](https://pdfcoffee.com/j1939-recommended-practice-for-a-serial-control-and-communications-vehicle-network-pdf-free.html) выбраны 73 общих и 19 зависящих от контекста назначений. Остальные функции сохраняются числом.

| Наблюдаемый запрос в PGN 59904 | Ответ | Интерпретация |
|---|---|---|
| 00 EE 00 | 60928, NAME | 11 бит кода изготовителя, функция, группа и система. Уникальный номер в подпись не входит |
| EB FE 00 | 65259, CI | Поля марки и модели по адресу. Серийный и инвентарный номера в сводке не показываются |

Для CI одинаковые правила действуют при разборе уже разрешённого ответа CDP+, отдельной полезной нагрузки и импорте CAN, включая BAM и адресный RTS/CTS. Показаны только следующие новые подсказки.

- SA 3, изготовитель ALLSN в SPN 586. Для модели MD3060 в SPN 587 подтверждается совпадение обоих полей из примера. [Allison 5 Gen, § B.5.41](https://www.scribd.com/document/546819541/5th-Gen-Datalink-Comm-2014SW-11-21-14), [6 Gen, § B.5.51](https://www.scribd.com/document/883557377/6th-Gen-Datalink-Comm-2022SW-04-14-22).
- SA 5, поле модели RNDML или RNDML с дефисом и четырьмя латинскими заглавными буквами либо цифрами. Это форма идентификатора основного селектора. Она не позволяет выбрать конкретную коробку. [Eaton UltraShift PLUS TRIG1110](https://www.eatoncummins.com/content/dam/eaton-cummins/products/ultrashiftplus/ultrashift-plus-installation-guide-TRIG1110-en-us.pdf#page=63) и [Procision TRIG0990](https://www.eaton.com/content/dam/eaton-cummins/products/procision/eaton-cummins-procision-transmission-installation-guide-trig0990-en-us.pdf#page=67).

Проверка MiniJ1939NameIndexTest включает синтетический NAME с SA 11 и данными 11 22 83 08 00 09 00 10, сборку CI, повтор адреса, несовпадение полей и отсутствие счётчика DTC по одной идентификации. Физические подключения, команды и разрешения адаптера не менялись.

### Mini · стоп-кадры J1939 в импортированной записи (#447)

В ручном импорте CAN или candump одной шины откройте «Блоки, запросы и стоп-кадры J1939». Раздел появляется при наличии подходящих сообщений. В нём видны момент получения, адрес, вид сообщения, код и параметры. Сопоставление DM1 и DM2 требует совпадения SA, SPN и FMI в этом файле. Даже если код совпал, принадлежность к тому же эпизоду и текущий статус по снимку определить нельзя.

| Назначение | PGN | Три байта запроса PGN 59904 | Формат ответа |
|---|---|---|---|
| DM4 | 65229 | CD FE 00 | Длина, DTC, шесть полей, возможное продолжение изготовителя |
| DM24 | 64950 | B6 FD 00 | Список SPN, признаки поддержки и размеры |
| DM25 | 64951 | B7 FD 00 | Длина, DTC, поля в порядке DM24 этого источника |

Обрабатываются одиночные кадры, BAM и адресный транспорт с RTS, CTS и подтверждённым окончанием. MiniJ1939Freeze использует шкалы 44 числовых SPN из MiniJ1939Parameters. Режим момента SPN 899 выводится кодом. Для прочих полей сохраняются номера и длины без догадок о единицах. При смене схемы старая сразу исключается. Неоднозначные заявки NAME отключают сопоставление. Передачи со сбитым порядком, неполным окончанием и ошибочной длиной не дают ложного подтверждения.

Пример синтетической записи для MiniJ1939FreezeTest. Снимок для SA 3, SPN 110, FMI 3 содержит 1000 об/мин и 50 % педали. Совпадение с DM1 не добавляет второй код.

```text
0 18FECA03 00 FF 6E 00 03 01 FF FF
1 18EA03F9 B6 FD 00
2 18FDB603 BE 00 1E 02 5B 00 1E 01
3 18EA03F9 B7 FD 00
4 18FDB703 07 6E 00 03 02 40 1F 7D
```

[SAE J1939-73 JUL2013, §§5.7.4 и 5.7.24–25](https://files.infocentre.io/files/docs_clients/126_2007766933_1266969_SAE%20J1939_73%20%282013%29.pdf#page=38) и [перечень UNECE](https://unece.org/fileadmin/DAM/trans/doc/2006/wp29/WP29-140-06e.pdf#page=14). Функция анализирует только импортированные данные. Поддержка конкретной машиной, инициализация и получение таких ответов через CDP+ требуют отдельного подтверждения. Состав команд адаптера не расширялся.

### Mini · J1708/J1587 и соответствия Eaton (#447)

Настройки → технический раздел → «Протоколы и адреса» → «J1587 · блоки и разбор кадров». Второй вход находится в ручном импорте. При выбранном J1587 он переносит введённый кадр или набор секций PID 192. Рабочий экран диагностики не меняется.

MiniJ1587Index содержит 89 сочетаний исполнения и MID. Для Renault DXi известны роли 26 MID. Для европейских Volvo FM и FH добавлено 53 сочетания из двух изданий Group 37. Схема 20177893 содержит 28 обозначений на 26 MID, а 20160445 содержит 29 на 27 MID. Адреса 136 и 203 неоднозначны. Номер схемы, обозначение A17 или B212 и начальный CHID ищутся по справочнику. Синхронизация потока описана по SAE J1708 §5.2.1. У 10 остальных записей суммарно 209 привязок к 90 разным PID, из них 47 привязок помечены «по запросу». Обозначения 80 EA 82 и 80 F3 82 относятся к середине сообщения J1587 для MID 130, без MID отправителя и контрольной суммы. Профили, схемы и годы ограничены источниками в карточках. Таблицу Volvo VN/VHD/VAH нельзя переносить на FH. Для Caterpillar в PID 243 различаются CTRPL с C-15 и C15, год по этим полям не определяется.

MiniJ1587Review разбирает каждую строку отдельно. Допустимы J1708 HEX с суммой, запрос > ответ, явно связанные секции через + и одиночные кадры DM1/DM2 в виде CAN ID#данные. Варианты исполнения видны по кнопке «Источник и протокол». Для пересчёта и сопоставления ошибок нужно выбрать исполнение. Проверочный пример Gen 3 — 82 C2 02 3B 37 48 даёт FC 52 и 72, а 18FECA03#00003B000701FFFF указывает на FC 52. Источники остаются раздельными. 294 строки MiniEatonJ1587 учитывают семейство КПП, PID или SID и FMI по таблицам TRTS0930/0940/0980. Поддержка запроса на машине, инициализация CDP+ и полевой результат из справочных данных не следуют.

Проверки MiniJ1587ReviewTest включают обе стороны всех соответствий, секции PID 192, страницу 2, контрольную сумму, ошибочные адреса, модели, неоднозначности и скрытие идентификаторов. Ввод не записывается в журнал. Передача на адаптер и автозапуск новых маршрутов отсутствуют.

### Mini · две линии одной колодки грузовика (#447)

Автоматический поиск → Грузовик → исполнение с «две сети OBD13» или «9 контактов C/D + F/G». MiniChassisLinks задаёт 15 исполнений для 13 моделей и 36 сочетаний с годом. Это узкие окна выбора для США и Канады. Кабель, двигатель и схему сверяют на конкретной машине. Обычные пункты без уточнения сохраняют прежнее поведение.

- 20 вариантов с OBD13. Mack Pinnacle MP8, TerraPro MP7/MP8, LR MP7 (2022–2025), Anthem и Granite MP8 (2025), Volvo VNR/VNX VN D13 (2022–2024). Только VECU5, прямой кабель и дизель с поддержкой OBD. Сначала ISO 15765-4 на 6/14 при 500 кбит/с, затем J1939 DL1 на 3/11 при 250 кбит/с. Второй опрос предварительно выбран. Перед чтением требуется подтверждение. Наличие CAN само по себе не подтверждает сервисы OBD.
- 16 вариантов с зелёной Type II. Mack MD6/MD7 Cummins B6.7 с US2017 (2022–2024) или US2021 и VECU5 (2025, выпуск с 01.01.2025), Kenworth T680/T880 и Peterbilt 567/579 с OBD CAN + Vehicle CAN (2017–2018, дизель MY2017+). Две независимые J1939. Первая C/D при 500 кбит/с, вторая F/G при 250 кбит/с. Подключение к CDP+ требует проверенного переходника C/D → 6/14. F/G по умолчанию выключена. Включать только при отдельно подтверждённом выводе F/G → 3/11 через двухканальный переходник. Это условие для кабеля Mini. Заводские таблицы описывают только сторону машины. При неизвестной распиновке или J1708 на F/G вторую пару не опрашивать. H/J не используются.

Для ISO используется имеющаяся последовательность CDP+ `*650`, `*652_9_8`, `*608 02 01 00`, `*608 01 03`, `*608 01 07` с проверкой ответов. Для J1939 выбор одной линии `*65B_6E_500` либо `*65B_3B_250`, DM1 `*608V00_FE_CA`, после пригодного ответа DM2 `*608V00_FE_CB` и при включённой идентификации `*608V00_FD_C5`, `*608V00_FE_EB`, `*608V00_FE_DA`. Сеансы последовательные. Перед сменой сети требуется штатное закрытие `*607`. Прерывание транспорта, отмена и ошибка журнала останавливают цепочку. Команд записи нет.

В раскрываемых сведениях об ответах источник определяется по линии и SA. Одинаковый SA на двух линиях даёт две отдельные записи. Способ чтения доступен в деталях кода. Отсутствие ответа не означает отсутствия ошибок. Для DL1 сверка 29-битного CAN ID вручную использует и PGN, и SA с сохранением битов страницы. Таблицы тяжёлых Mack и Volvo содержат 38 и 37 пар соответственно, включая DM1 двигателя SA 00. Для MD US2021 оставлены 35 пар, для MD US2017 только перечень адресов. У PACCAR в этом дополнении есть только привязка линий. Набор блоков DL1 не переносится на C/D. В [PDU1](https://docs.kernel.org/networking/j1939.html) адрес назначения учитывается отдельно от PGN, в том числе для сообщения кабины CM1. Для ERC1 исключён SA 0F из примечания «до 2007 года». Ограничение изготовителя на отбор мощности Mack и пометка о коробках I-Shift/mDrive для EBC5 учтены отдельно. Справочник не выполняет передачу. Результаты реальных машин требуют полевых журналов.

Заводские схемы и таблицы источников

- Mack [HD VECU5](https://www.macktrucks.com/media/files/body-builder/2026/mack-section-3-vecu-5-1.pdf#page=95) и [редакция 2022](https://www.macktrucks.com/media/files/parts-and-service/support/body-builders/manuals/heavy-duty/2022/sec-3-vecu5-electrical-wiring-and-connections.pdf#page=78), Volvo [VN VECU5](https://www.volvotrucks.us/media/vtna/files/shared/body-builder/manuals/2024/volvo-section3-vecu5-final.pdf#page=42).
- Mack MD [2022](https://www.macktrucks.com/media/files/parts-and-service/support/body-builders/manuals/medium-duty-manuals/2022/md-section-3-document.pdf#page=32), [2024](https://www.macktrucks.com/media/files/body-builder/2024/mmd-section-3-final-22052024.pdf#page=37) и [VECU5 2025](https://www.macktrucks.com/media/files/body-builder/2025/md-section-3-vecu5-9-25.pdf#page=42).
- [Kenworth](https://www.kenworth.com/media/1gznmubb/kenworth-t680-t880-body-builder-manual-2017.pdf#page=174) и [Peterbilt](https://www.peterbilt.com/static-assets/documents/resources/peterbilt_heavy_duty_body_builder_manual_2017.pdf#page=184), разделы диагностических разъёмов 2017 года.

### Mini · КамАЗ Cummins, номера ЭБУ и запись Scania BWS (#447)

Автоматический поиск → Грузовик → КамАЗ → модель → год → точное исполнение. MiniCumminsApplications добавляет 36 сочетаний двигателя, ЭБУ и шасси для 13 моделей. 12 сочетаний Евро-3, 11 Евро-4, 13 Евро-5. Ограничения меню 2008–2012, 2013–2015 и 2016–2021 дают 171 строку с годом. Это выбранные окна поиска. Заводские периоды конкретного шасси и комплектация по ним не устанавливаются. Сверить таблички, вариант REPTO, тип ЭБУ и схему. Для 65116 и 65117 у двух более новых серий мощность не задана. Уточнена прежняя общая подсказка CM2150C для Евро-3.

- Кандидаты существуют только для чёрной Deutsch 9 Type I при подтверждении отдельной сервисной J1939 двигателя C/D, 250 кбит/с и кабеля C → 6, D → 14 CDP+. Нельзя выбирать этот сценарий при неизвестной линии, Type II, OBD, J1708 или K-line. Штатный драйвер отправляет `*65B_6E_250`, `*608V00_FE_CA`, после пригодного DM1 и при штатном обмене `*608V00_FE_CB`, `*608V00_FD_C5`, `*608V00_FE_EB`, `*608V00_FE_DA`, завершает `*607`. Без новых команд, записи и переключения кабелей. Ответы конкретных ECU требуют полевой проверки.
- Детали блока → идентификация. В проверенном PGN 64965 только для SA 00 используется точная пара артикул и изготовитель. 93 уникальных номера. Сохраняются ведущие нули. Допустимы документированные форматы Bosch, MAN и Mercedes. Совпадения 4921776 и 4963807 неоднозначны. В PGN 65259 CMMNS означает марку компонента. Эти подсказки не выбирают шину или прошивку и не подтверждают совместимость. Серийные номера, VIN и расположение в поиск не попадают.
- Настройки → технический раздел → Протоколы и адреса → Номера ЭБУ и CAN надстройки Scania. Поиск номера и 46 привязок Bosch с фильтрами кВт и ГГГГММ. Из них 41 для IVECO, четыре FAW и одна Dongfeng. Для идентичной мощности, модели и блока IVECO перекрывающиеся интервалы объединены. Ограничения по аппаратуре не разрешают передачу на дополнительных машинах.
- Scania BWS, изолированная сверка до 64 непустых строк ID или ID#данные с восемью байтами. 46 фиксированных ID и таблица 12 адресов. Дополнительно семейство 18FECAxx для статуса ламп. У BMS приоритет у EBC1. 18FEDA2E сообщает версию интерфейса. Запись BWS не подтверждает чтение ошибок. Неоднозначный 18FEFB10 исключён. Применимость по датам перепроверяется по заводу и шасси.

Источники и границы

- [Модельный ряд Cummins](https://www.automotor.ru/page/katalog_Cummins), [65116/65117](https://www.drom.ru/catalog/kamaz/engine/), [модификации МАЗ](https://uzst.ru/tech/avtomobili-maz/srednetonnazhnye-gruzoviki/srednetonnazhnyj-bortovoj-maz-4371-w1-428429-000), [применяемость контроллеров](https://www.inj.ru/index.php?productID=666) и [дополнение по Евро-5](https://pro-scan.ru/wa-data/public/site/files/%D0%A1%D0%BF%D0%B5%D1%86%D0%B8%D1%84%D0%B8%D0%BA%D0%B0%D1%86%D0%B8%D1%8F.pdf#page=1). [Диагностическая колодка КамАЗ](https://omas.ru/wp-content/uploads/2025/08/Scanmatik2-2_21_9.pdf#page=76) и [различие Type I и II](https://motorclaimguru.co.uk/wp-content/uploads/2023/05/CAN-Bus-The-Ultimate-Guide.pdf#page=122) описывают разные стороны проверки.
- [Справочные номера изготовителей](https://xn--90abj1cm2d.xn--p1ai/bloki/ebu-dvigatelya/), [код CMMNS](https://c-a-i.net/USB3G_download_examples/j39), [поля ECUID](https://forge.codesys.com/forge/talk/CODESYS-V2/thread/e3add933b3/dbf2/attachment/SAEJ1939_71.pdf#page=1045). Номера из независимого каталога требуют сверки по маркировке.
- Bosch Electronic Service · [0281020067](https://www.bosch-repair-service.com/de/motorsteuergeraet/bosch/edc7c32-0281020067001/), [0281020131](https://www.bosch-repair-service.com/de/motorsteuergeraet/bosch/edc7c32-0281020131001/), [0281020048](https://www.bosch-repair-service.com/en/engine-control-unit/bosch/edc7uc31-0281020048001/), [0281020146](https://www.bosch-repair-service.com/en/engine-control-unit/bosch/edc17cv41-0281020146001/), [0281020074](https://www.bosch-repair-service.com/en/engine-control-unit/bosch/edc7uc31-0281020074001/), [0281020190](https://www.bosch-repair-service.com/en/engine-control-unit/bosch/edc17cv44-0281020190001/), [0281020103](https://www.bosch-repair-service.com/en/engine-control-unit/bosch/edc7uc31-0281020103001/).
- [Scania CV AB 11:90-01, выпуск 1, 2013](https://www.truckspares365.co.uk/hub/wp-content/uploads/2022/08/Scania-trucks-Fault-Codes-PDF-CAN-interface-for-bodywork.pdf#page=6), стр. 6–11, 23–24, 57, 129 и 136.

### Mini · адреса и форматы чтения (#447)

Настройки → технический раздел → «Протоколы и адреса». MiniOemEvidenceDialog и MiniOemEvidence работают локально. Доступны поиск по названию, запросу, заголовку TXD, полям SA, FU и распознавание источника по полученному CAN ID DM1 или DM2. При совпадении SA у International и DTNA выводятся оба варианта. Сверка принимает один собранный ответ прикладного уровня для выбранной строки. Поле очищается при выходе, в журнал не передаётся.

187 привязок X-Gauge к 14 исполнениям, 173 различных сочетания заголовка и запроса. Для Sprinter 3.0 с 2019 года 58F1 и 5AF1 оставлены обозначениями TXD. Для Bosch EDC7 Y281 S365 v1.4 доступны 26 опций идентификации и разбор ответа 58 с проверкой количества, BCD и статуса каждого кода. Отдельно учтены три сетевых DID прицепа и 27 значений поля функции, включая FF. В подробностях 66B используется поле функции из записи ошибки. Стандарт 2023 года описывает смешанную адресацию TTN. Нельзя переносить её приоритет на другие сегменты или подставлять в настройки CDP+.

Контрольные примеры MiniOemEvidenceTest — SA 209 и 18FECAD1, выбор 221310 между Ford 7.3 и 6.0, F001 для прицепа, 1800FF00 для Bosch с ответом 58 02 01 23 E4 39 99 28. Проверки транспорта и масштабов сигналов на автомобиле остаются открыты. Драйвер, автоматическая отправка команд и список разрешённых физических маршрутов не изменялись.

### Mini · соединение CDP+ и результат опроса (#447)

Если адаптер уже подключён службой, чтение fieldRead (включая TK4-24), OBD CAN и опрос J1939 используют этот же канал выбранного устройства. Служба остаётся единственным читателем RFCOMM. MiniSppInbox передаёт ответ только текущей операции. В режиме ожидания команды не отправляются. Режимы с отдельным соединением и запуск без удерживаемого канала сохраняют прежнее поведение.

SPP_REUSED отмечает вход в опрос через существующее соединение. SPP_RETAINED означает, что связь остаётся открытой после подтверждения завершения и проверки буфера. Отрицательный ответ двигателя с последующим успешным закрытием и подтверждённое завершение после отказа инициализации J1939 не требуют разрыва SPP. Нет автоматического повторения команд. Утрата связи, отмена посреди обмена, неподтверждённое завершение или лишние байты исключают дальнейшее использование потока этой операцией. Статус ЭБУ и состояние Bluetooth учитываются отдельно.

Журнал допускает одну запись опроса рядом с живым соединением. Открытые записи не попадают в экспорт завершённых. В статистике и обезличенной ленте восстановлены режимы fieldRead и obdCan. Проверки MiniSppInboxTest и MiniHeldReadTest. Для приёмки нужна проверка на Android с CDP+ при последовательных чтениях, отмене, отключении из уведомления и реальной потере питания.

Mini #447 · Автоматический поиск → Isuzu → ELF → 2016 · ABS TK4-24. Только после проверки исполнения, кабеля и питания. Выбор в меню относится к диагностическому профилю, фактическое шасси и год обмен не устанавливает. Запись USB, полученная 29.12.2026 (по часам захвата 25.12), подтвердила CDP+ 3201, открытие 655, настройку 605, запрос ошибок 19 D2 FF 00 и адрес ответа 29 к тестеру F1. После закрытия зафиксирован переход от занятого состояния к свободному. Выделить физическую линию, её контакты или стандарт из имени команды невозможно.

Однократное чтение с проверкой готовности, отдельным журналом fieldRead, карточкой ошибки и результатом без исходных данных. Подтверждёнными считаются только две наблюдавшиеся формы списка. При сохранении полей и длины одиночной записи другой код шасси показывается как возможный, без присвоения ему описания C0253. Другой ответ не означает отсутствие ошибок. Границы и формат нескольких DTC пока не установлены. Для C0253 сторона требует сверки по исполнению. Полевое описание указывает заднее правое колесо, [руководство NKR/NPR/NQR, 5A4, таблица 11](https://manualmachine.com/isuzu/nkr/4536362-service-manual/) указывает RL. Однозначно назначать сторону по этому коду нельзя.

Не подключать этот профиль по совпадению марки, года или адреса. Двигатель F и коробка (667), ABS ESC и ещё одна попытка по адресу C0 (619), а также Generic OBD не дали списка в этой записи. Новых переходов между ними нет. Очистка из исходной сессии исключена. Нужна проверка на машине через Bluetooth с совместимым кабелем и подтверждённой маркировкой.


### Mini · источник каждой записи об ошибке (#447)

- В раскрытой ошибке и в её полной карточке показывается способ получения кода. Раздел «Для мастера» содержит канал и совпадения в других ответах текущего опроса. Свёрнутые списки и начальный экран остаются без дополнительных подписей.
- MiniFaultOrigins связывает запись с блоком, её позицией и исходным кодом в момент разбора списка. Для OBD учтены режимы 03/07 и согласованный канал ISO 15765-4. Для SAE J1939 показаны DM1/DM2, PGN, адрес SA в HEX, пара и скорость конкретного маршрута. Actros MP3 использует адрес из профиля K-line, Scania S6 и S — адреса и скорость своего CAN-сеанса. Записи TEBS остаются наблюдениями без присвоения SPN или названия неисправности.
- При повторном разборе журналов Actros MP3 и Scania S6 тот же источник восстанавливается из проверенного обмена. Показ совпадений ограничен одинаковым форматом кода, предыдущие ответы исключены. Одинаковый номер на разных блоках не объединяет неисправности. Нет привязки по описанию, марке или последнему выбранному каналу. Деморежим не показывает реальное подключение. Тесты MiniFaultOriginTest.

### Mini · автоматический опрос по двум протоколам (#447)

- В «Читать машину» MiniProtocolSearch сопоставляет точное исполнение с двумя существующими процедурами. До запуска водитель сверяет схему, питание и один кабель для обоих этапов. Вторую проверку можно снять. При изменении выбора подтверждение сбрасывается.
- Первый этап для грузовых OBD13 и двух профилей FAW LNG 2023 проверяет ISO 15765-4 на 6/14. Второй этап обращается к отдельной J1939 на 3/11 при 250 кбит/с. Ожидаемые скорость и формат первого этапа проверяются независимо. Одна пара на кабеле, FMS или совпадение марки не подтверждают вторую сеть.
- В 67 привязках MiniObdApplications два этапа получили 47 сочетаний модели и года. Это 32 варианта Mack VECU4 MP7/MP8 и 15 Volvo VECU5 D11/D13 (VN, VHD, VAH 2021–2024 и VNL 2022–2024). Также проверяются имеющиеся профили Volvo VECU4 и Mack Anthem/Granite VECU5. Для FAW нужны точные варианты J7/J6V LNG CA6SM4, для Actros MP3 после адресной части отдельно предлагается OBD двигателя. Ограничения Isuzu и Scania сохраняются.
- Схемы и скорости в разделе 3 руководств для кузовостроителей [Volvo VECU4](https://www.volvotrucks.us/media/vtna/files/shared/body-builder/manuals/2023/maint-1567837-volvo-section-3-vecu4-updates.pdf#page=42), [Volvo VECU5](https://www.volvotrucks.us/media/vtna/files/shared/body-builder/manuals/2024/volvo-section3-vecu5-final.pdf#page=42), [Mack VECU4](https://www.macktrucks.com/media/files/body-builder/2024/mack-section3-vecu4-pdf-final-1106.pdf#page=79) и [Mack VECU5](https://www.macktrucks.com/media/files/body-builder/2024/mack-section3-vecu5-pdf-final-1106.pdf#page=94). Проверка в полевых условиях остаётся открытой.
- MiniDriverSearch ждёт закрытия каждого сеанса и журнала. При отсутствии ответа после штатного завершения возможен следующий подтверждённый этап. При расхождении канала, потере связи или сбое журнала очередь останавливается. Ответы разделены по протоколам и адресам. Тесты MiniProtocolSearchTest и MiniObdApplicationsTest. Команды CDP+, настройки реле, доступ к K-line и J1708 не расширялись.

### Mini · адреса и идентификация в одном опросе (#447)

- В J1939 MiniScanResult различает 99 глобальных ролей SA 0–98 в десятичной записи. [Таблица адресов](https://www.isobus.net/isobus/sourceAddress/index), [сверка названий](https://docs.rs/j1939/latest/j1939/enum.SourceAddress.html). SA 232 остаётся условной подсказкой Allison в динамическом диапазоне. Роль помогает найти блок, точное исполнение по ней не устанавливается. Шлюз прицепа не подтверждает чтение EBS прицепа.
- CdpJ1939Identity и CdpJ1939Envelope после полного DM1 принимают только целые группы ответов на уже разрешённые PGN 64965, 65259 и 65242. Если источник ответил только на идентификацию, у него отдельная карточка связи без числа ошибок. При наличии только DM2 сохраняется архив с явным отсутствием DM1. Идентификаторы не расширяют список адресов для чтения параметров. В TXT Isuzu сохраняются название по справочнику и статус без содержимого идентификации.
- В живом чтении MiniObdCan через CDP+ после 03 и 07 однократно проверяет объявленные маской 01 00 поля CHECK, обороты и стандарт OBD. В записи Actros от 28.12.2026 см. ответы в кадрах 9340, 9466, 9560 и 27048. Для PID 1C код 0F не опознан, 15 в HEX означает WWH-OBD по [J1979, B23](https://yabb.autonerdz.com/yabbfiles/Attachments/1979v3.pdf#page=126). Это характеристика ЭБУ. Она не включает иной транспорт. В ответ на 0A был получен только маркер FF, автоматический запрос 0A не добавлен.
- ТехБаза → ЭБУ · разобрать запись → UDS · адреса CAN. Один сеанс, одна сеть, до 64 заранее сопоставленных пар полных PDU. Формат строки «ID запроса, данные, ID ответа, данные» через пробел без запятых. Пример `7DF 22F810 7E8 62F81001`. [11 и 29 бит](https://meganorm.ru/Data/580/58073.pdf), [перечень DID](https://udsoncan.readthedocs.io/en/latest/_modules/udsoncan/common/dids.html), [ISO 27145-3, приложение A](https://previewnorm.com/iso/ISO%2027145-3-2012%20PDF.pdf#page=34), [SAE J1979-2](https://saemobilus.sae.org/standards/j1979-2_202104-e-e-diagnostic-test-modes-obdonuds), [поля F4xx, с. 5](https://ww2.arb.ca.gov/sites/default/files/barcu/regact/2021/obd2021/fro-obdiienforcement.pdf#page=5). Для F810 со значением 01 марку и версию стандарта автоматически не выбираем. Это офлайн-разбор без отправки через CDP+. Серийный номер и VIN исключены из списка DID.
- Проверки MiniNetworkIdentityIntegrationTest, MiniNetworkResultsTest, MiniLiveEcuTest и MiniAddressIdentityTest. Проверка на машине с конкретным адаптером остаётся отдельным этапом.

Mini · MAN TGX и TGS, вариант X200 из #2288. В списке 2012–2026 диапазон лет ограничивает поиск. Перед опросом требуется сверка 16-контактной колодки, 250 кбит/с и назначения сети на конкретной машине. В [руководстве MAN T 160, стр. 51](https://www.scribd.com/document/557217840/man-edc) линии HD-OBD выведены на 6/14, отдельная линия связи на 3. Из этой таблицы нельзя установить скорость, поддержку списков DM1 и DM2 или подтвердить команды K3. Обычная модель без выбора X200 не запускает этот профиль.

Mini · Автоматический поиск → выбрать машину → проверить разъём → Читать машину. MiniDriverSearch передаёт в SppProbe каждое обращение отдельно. Для одного подтверждённого маршрута J1939 после ответа DM1 и этапа DM2 используется ExtraSnapshot.IDENTITY. В списке блоков поле ecuIdentity относится только к тому же сеансу, маршруту и адресу источника. В ручном режиме есть отдельный флажок для одной сети. Для импорта J1587 поддержан PID 243. Пункт ТехБазы «ЭБУ · разобрать запись» позволяет разбирать отдельные ответы без подключения.

Mini · Для Scania G учитываются сигнатуры EMS S6 HPI и PDE, ACC1 и других блоков. Volvo FH4 показывает результаты связи с двигателем и тормозами раздельно. Для Knorr TEBS значения отдельных записей оставлены без предположений об активности. Подтверждение адаптера WABCO не считается ответом блока.

Mini · При стандартном OBD CAN после двух списков и штатных параметров проверяется 09 00. Запрос 09 02 разрешён только при выставленном бите в ответе того же сеанса. Основание — запись Actros 28.12.2026, кадры 8716/8758 и 34528/34568. Полный ответ 09 02 исключён из журнала, на экран выводится только WMI. Списки 03 и 07 отображаются раздельно в отчёте. Ограничения конкретной машины и поддержки ЭБУ сохраняются. Общая диагностика двигателя не подтверждает фирменное опознавание. Тесты MiniLiveEcuTest, MiniNetworkIdentityIntegrationTest, MiniObservedScaniaReadTest, MiniDriverPlanTest.

Mini · Общий офлайн-поиск в кратком списке, карточке блока и импорте. Для J1587 учитывается MID, для UDS сохраняются шесть знаков. Код OBD целиком, без преобразования из UDS. Применимость проверяется по источнику. A1 без подтверждённого формата исключён. Для Isuzu F/G 6HK1 MY2008–09 доступен запрос «6HK1 FLASH 227» с несколькими вариантами.

Mini · Поиск SPN без FMI показывает варианты и обозначения параметров, с FMI — только совпадающие пары. WS C760 по адресу 98 условен до идентификации WS. A1 сохраняет исходные коды. В общем поиске по коду доступна таблица NOx V56 MAN/Mercedes, например P1956.

Mini · Только в расширенном режиме → выбор модели → серия → «Показать каналы и скорости». Справка для точного варианта и года берёт маршруты из MiniSelectedSae и отдельно показывает дополнительное подключение PACCAR. Открытие справки не выбирает линию. Для Cummins проверяйте схему колодки по [Volvo VECU5, с. 41–42, 65](https://www.volvotrucks.us/media/vtna/files/shared/body-builder/manuals/2024/volvo-section3-vecu5-final.pdf#page=41) и [Mack MD VECU5, с. 41–43, 52](https://www.macktrucks.com/media/files/body-builder/2025/mmd-vecu5-final.pdf#page=41). Скорость конкретной сети и ответ на диагностику проверяются отдельно.

Mini · «История» → «Сеансы Autocom» → «Сеансы Bluetooth · ошибки и параметры». Список фильтруется по машине, дате и выбранному блоку. Для Scania S6 и подтверждённых адресных списков Actros MP3 выберите сеанс и блок или нажмите «Найти код или блок». Поиск внутри записи сохраняет принадлежность к ЭБУ и номер записи даже для повторяющихся кодов. «Назад» возвращает к выдаче, «Полный отчёт» открывает исходное представление с техническим поиском. Один локальный файл соответствует одному сеансу. Состояние ЭБУ в истории относится только к моменту чтения. Неполные данные помечены, отдельные подтверждённые списки не определяют состояние всей машины. Запись обрабатывается локально без подключения к адаптеру и без перезаписи журнала.

Mini · «Проверка машины» → «Читать всю машину» или «Выбрать блок». При фирменном чтении MiniEquipment.kt переводит адреса уже выбранного профиля в понятные названия. На Scania отдельно отмечены двигатель, тормоза и координатор, на Actros MP3 — двигатель, тормоза, FR и GM. Предупреждение учитывает только текущие цели. «Без ответа» показывает адреса, а не число неисправных или установленных блоков. Результат опроса не доказывает комплектацию. Два варианта КПП Scania учитываются вместе. Уточнение «Робот» или «Механика» действует только на подсказку текущего чтения и не меняет запросы. Для 1–4 записей нажмите на строку для раскрытия и повторно для сворачивания, для длинных списков сразу открывается карточка. Фото серий Scania G, P, R и Mercedes-Benz Actros MP3 доступны офлайн. Нажмите на фото, чтобы открыть данные автора и лицензии. Для неподходящих поколений остаётся название машины. В отладочном сценарии проверяются отказ от ложной тревоги, отсутствие ответа двигателя и раскрытие короткого списка.

Mini · На экране чтения грузовика показаны текущее соединение с адаптером и отдельный результат каждого ЭБУ. Сводка разделяет ответы, полные списки и число полученных кодов. Фильтры открывают все блоки, блоки с кодами и адреса без подтверждённого ответа. При повторном опросе одного блока предыдущие ответы помечаются отдельно. В фирменной диагностике «Читать всю машину» запускает общий сценарий после подтверждения. «Выбрать блок» открывает доступные блоки этой машины. В результатах нажмите на блок, затем на его ошибку. В карточке видны машина, блок, код, описание и раздел «Что делать». Кнопки переключают записи только этого блока. «Назад» возвращает к списку. Подробности и исходные данные находятся в разделе «Для мастера». Экран проверяется на синтетическом примере в отладочной сборке.

Mini · В разделе «Разбор записи грузовика» панель «Параметры Scania 94 и Isuzu по записи» открывает локальную таблицу MINI-PARAM-1. Предварительные расчёты по введённым TX/RX не передаются адаптеру и не попадают в историю неисправностей. Файл загружается на время просмотра.

Mini · Сетевое чтение грузовика позволяет отключить запрос архива на время работы с выбранной машиной. Параметры и адресные сеансы сохраняют свои сценарии. Knorr TEBS позволяет отдельно получить идентификатор через ISO 7638. При обычном чтении ответ идентификации виден и после отказа в выдаче списка.


Mini · ISO 7638. CdpPreparation объединяет два прохода проверки CDP+ для Scania S6, Knorr и WABCO TEBS E. Trailer66B различает F1 и E8 при импорте USB, отдельно проверяет подтверждение транспорта, пару 19 07/08 и закрытие. В записи обе попытки без RX после 606T. Положительные тесты синтетические. E8 только для анализа. Режим wabcoTebs проверяет связь через 66B и сохраняет обмен. TrailerLinkReview сохраняет результат 606T при сбое закрытия или последующей проверки готовности. В истории учитываются только подтверждённые пары команд и ответов. Чтение кодов WABCO пока недоступно.
Начните с [AGENTS.md](../AGENTS.md), [#432](https://github.com/shipaka/traksos/issues/432) и [действующих решений](ACTIVE_SOURCE_OF_TRUTH_2026-11-20.md). Сверьте задачу с последними указаниями владельца. Эта карта описывает код. Версии на сервере и телефоне проверяйте отдельно.

[Открыть кабинеты](#стенд) · [Найти код](#поиск) · [Модули](#модули) · [Android и Mini](#приложения) · [Диагностика](#сбои) · [Проверка](#приёмка)

## Стенд

Для просмотра до релиза используйте настоящие экраны и API с учебными записями. На машине разработчика нужны Node 22+, npm и локальный PostgreSQL. Один раз создайте пустую БД от имени своего локального пользователя PostgreSQL. Если она уже есть, пропустите createdb. Команды выполняются из корня.

```sh
npm install --no-package-lock
npm run build
createdb -h 127.0.0.1 -U postgres review_sandbox
node --import tsx scripts/review-cabinets.mjs
```

[Выбор кабинета на этой машине](http://127.0.0.1:18230) → роль → тестовые документы → рабочий стол. Смена роли через этот же адрес. Для пары клиент и мастер нужны разные профили браузера, поскольку вкладки делят хранилище. Гостя проверяйте в чистом профиле на http://127.0.0.1:18231. После правок пересоберите web и перезапустите. Ctrl+C останавливает процессы. Данные и тестовые согласия сохраняются в БД.

- Для другого порта или пользователя передайте REVIEW_DATABASE_URL через локальное окружение. Допустим только 127.0.0.1 и база review_sandbox. Не подключайте копию реальных данных. Не проксируйте эти два порта в интернет.
- [Запуск](../scripts/review-cabinets.mjs) применяет миграции, заполняет учебные аккаунты, открывает тестовый магазин, активирует пилоты сотрудников и имитацию расчётов. SMS и push пишутся в журнал. Ключи генерируются на запуск. Ссылку входа выдаёт локальная форма по клику на 45 секунд, обмен однократный. Пароль администратора рабочего сайта не нужен.
- На развёрнутом стенде штатный путь другой. Администратор → [тестовый центр](https://traksos.ru/#/admin/test-center) → отдельный домен → SandboxEnter → выбранная роль. См. [настройки](../deploy/docker-compose.sandbox.yml), [билеты](../server/src/services/sandboxTickets.ts) и [переход](../web/src/screens/isolatedSandbox.tsx). Старый #/preview закрыт. Публичный вход на сервер этим запуском не добавляется.
- В тест-центре основного сайта сверяйте версии сайта и стенда. Для смены ролей внутри стенда откройте учебного администратора, затем «Тестирование кабинетов» и найдите роль по разделу, например «магазин». На стенде статус магазина читается из /api/shop?light=1. Он показывает доступность каталога, наличие товаров проверяйте поиском. При отказе /api/sandbox/switch-role заново войдите через тест-центр основного сайта. Сервер требует действующую сессию sandbox-supervisor.
- Для серверной песочницы в docker-compose.sandbox.yml предусмотрен TRAKSOS_SANDBOX_SHOP=true. Нужны SANDBOX_INSTANCE=true, TRAKSOS_SANDBOX_MOCK_CHECKOUT=true и провайдеры mock/log/log. При старте добавляется только отсутствующая настройка enabled. Если администратор ранее закрыл витрину, её состояние сохраняется. Проверяйте GET /api/shop?light=1 и /api/shop/search в сессии учебного клиента. Для отключения задайте флагу значение "false" и пересоздайте только тестовое приложение. На основном домене эта настройка не действует.
- При обновлении VPS [скрипт релиза](../deploy/update-site.sh) читает отдельный проект из TRAKSOS_SANDBOX_DIR. Для него нужны Python 3 и Docker Compose с config --format json. Если в итоговом окружении sandbox-app нет TRAKSOS_SANDBOX_SHOP и все условия из предыдущего пункта выполнены, скрипт подключает [дополнение](../deploy/compose.review-shop.yml) только для стенда. Оно действует при этом запуске Compose. Самостоятельное пересоздание контейнера из старой папки может убрать флаг. Для постоянной настройки укажите его в окружении sandbox-app внешнего проекта. Чтобы явно отключить, задайте строку "false" и пересоздайте sandbox-app. При сообщении «default skipped» сверьте провайдеры и режим стенда. Полный вывод docker compose config содержит секреты, не публикуйте его.
- Действия, требующие членства, назначенной заявки, привязанной машины или документов, по-прежнему проверяют эти условия. Нужный объект создайте в исходной роли. Стенд не имитирует подтверждение банка, отправку оператором или ответ ЭБУ.

## Поиск

[Индекс](../scripts/project-map.mjs) строится заново по текущему коду. Аргументы фильтруют строки по всем подстрокам, регистр не важен. Без аргументов выводится весь TSV.

```sh
node scripts/project-map.mjs web '#/shop'
node scripts/project-map.mjs api /orders/ step
node scripts/project-map.mjs source fleet
node scripts/project-map.mjs android MiniSelectedRead
node scripts/project-map.mjs test sandbox
```

Web показывает ветви switch (a) в [main.tsx](../web/src/main.tsx) и прямые импорты компонентов. Гостевые ссылки до switch находятся в [guestCatalog.ts](../web/src/guestCatalog.ts). API показывает буквальные пути в вызовах get/post/put/patch/delete и второй аргумент. У Router false означает публичный доступ, true требует сессию, массив ограничивает роли. Всегда проверяйте дополнительные условия внутри обработчика. Динамические пути, вложенные экраны и фактическую регистрацию в текущем окружении уточняйте в коде. Списки файлов берутся из git ls-files.

## Модули

Путь от клика до результата проходит через [меню](../web/src/cabinetMenuGroups.ts), [режим роли](../web/src/cabinetMode.ts), [маршрут](../web/src/main.tsx), [клиент API](../web/src/api.ts), [роутер](../server/src/http/router.ts), [регистрацию API](../server/src/app.ts), [сервисы](../server/src/services) и [PostgreSQL](../server/migrations). Ответ перечитывается через API. Изменения между сессиями доставляет [WebSocket](../server/src/realtime/gateway.ts). Таймеры и восстановление операций запускает [main.ts](../server/src/main.ts).

В таблице имена экранов относятся к [web/src/screens](../web/src/screens), имена служб к [server/src/services](../server/src/services). Правила расчёта и переходов лежат в [domain](../server/src/domain).

| Задача и вход | Экран → источник | Что проверить после действия |
|---|---|---|
| Гость, вход, регистрация партнёра, восстановление | ownerDesktopHome20261120, login → auth, providers/sms | Пароль для входа. Для регистрации и восстановления проверять код на соответствующем контуре. Права выдаёт сервер. На учебном стенде обычная авторизация отключена |
| Оферты, обучение, профиль | offers, roleTour, firstRoleTour, client → /api/me/offers | Редакция и роль совпадают. После принятия перечитать статус. Первичный обзор клиента содержит 4 экрана по 3 темы. Существующий учебный аккаунт не проверяет новую регистрацию |
| Клиент и водитель #/sos, #/new, #/orders | client, order → orders, domain/dispatch, orderState | Найти заявку у второй стороны. Проверить лимит водителя, подтверждение владельца и восстановление после потери сети |
| Мастер, эвакуатор #/work | performer, performerOrderWindow → orders.performerStep, orderSla | Принять → выехать → прибыть → согласовать сумму → подтверждение клиента. Для консультации выезда нет. При споре вернуть в работу |
| Деньги, бонусы, отмены | economicsGuide, order → settings, domain/defaults, money, paymentPolicy, payments | Копейки. При базовых 5% с каждой стороны за 10 000 ₽ клиент отдаёт 10 500 ₽, исполнитель получает 9 500 ₽. Лимит 5 000 ₽ на сторону. Сверить акцию, приоритет, ставку заказа и видимость только своего сбора. Завершение работ и зачисление денег проверять отдельно |
| Владелец #/fleet, #/garage, сотрудники #/fleet-staff | fleet, client, fleetStaffPilot → fleet, fleetMaintenanceDates, fleetOrganizationMemberships | Назначение водителя, история по машине, отзыв прав, сроки ТО. Флаг пилота не выдаёт членство |
| СТО и совмещённый мастер #/services, #/booking, #/base | base, hybridCabinetSwitch в web/src → service, sto*, /api/base/bookings | Запись клиента → ответ СТО → машина в работе → счёт. Проверить смену кабинета и доступ владельца |
| Управление магазином #/admin/section/shop | admin → AdminShop, shopCatalogAdmin | Только для администратора. Проверить вкладки заказов, товаров, справочника, фотографий и получения, отказ клиенту и модератору. Просмотр не меняет settings.shop.enabled. Проверка в e2e/shop-buyer-context.mjs |
| Поиск запчастей → Крепёж, подшипники и климат | shopArchive, scripts/shop-catalog/parts_terms.py | Проверить «болты», «радиатор печки» и поиск по OE в разделе. В общий каталог добавляются номера с единственной ссылкой DT и совпадающим узлом. Эти номера не подтверждают привязку к автомобилю. |
| Массовая загрузка №18 | scripts/shop-catalog/pack_batch18.py → pack_models.py | Вход — индекс №17 и catalog.db из снимка 13. Обновить индекс и словарь моделей вместе. Проверить 1891431 на XF 105 и XF 95, сохранение нулей и отсутствие запросов до подтверждения. |
| Массовая загрузка №19 | scripts/shop-catalog/pack_batch19.py → pack_models.py | Передать каталог shop-data №18, catalog.db из снимка 13 и пустую выходную папку. В ней пересобрать словарь моделей. Скопировать полученные файлы в shop-data с сохранением reserve и review. Проверить DAF 0072251 в тормозах, Scania 4-SERIES в пневматике и отсутствие предложений по неподтверждённой карточке. |
| Применяемость по грузовым сериям | scripts/shop-catalog/pack_truck_series.py → shopModels.ts | Передать текущий shop-data, Catalog-13 catalog.db и новую выходную папку. Проверить совпадение марки, артикула, узла и грузового издания. Обновить индекс и словарь моделей вместе. Привязка серии работает в общем поиске. Для подбора по карточке действует отдельная проверка VIN. |
| Поиск по артикулу | shopArchive.ts, scripts/shop-catalog/pack_commercial.py | Резерв содержит только commercial_directory. При сборке исключить смешанные справочники и удалить устаревшие части резерва. Проверить отсутствие Volvo 11003672 из смешанного справочника и сохранение Volvo 1062547 из основного каталога. |
| Общий поиск по модели | shopModels, shopArchive → scripts/shop-catalog/pack_models.py server/src/shop-data | После пересборки каталога пересобрать models.json.gz. Сравнить «фонарь Volvo FH12» и «Вольво FH 12 фонарь». В карточке используются только подтверждённые привязки. |
| Сверка ведомости VIN в Справочнике | shopReview, scripts/shop-catalog/pack_review.py → server/src/shop-data/review.json.gz | До 100 номеров одного узла. Проверить границы месяца, смену двигателя и повторную подачу изменённого списка. Подсказки по году и двигателю не создают привязок без администратора. |
| Подбор по карточке → AdminShop → Справочник | shopArchive, shop_vehicle_oe, scripts/shop-catalog/pack_shop.py | Индекс server/src/shop-data загружается на сервере. Сверить номера по VIN через /api/admin/shop/archive. Модель сама по себе не подтверждает применяемость. Проверить сброс при смене двигателя. Для живых цен требуются TRAKSOS_SHOP_LIVE_OFFERS=1 и AUTOKONTINENT_AUTH_FILE. |
| Магазин #/shop, доставка #/courier | shop, courier → shop, shopCatalog, shopCourierDeliveries | В общем поиске по номеру видны подтверждённые аналоги. При включённых предложениях /api/shop/search по технике и разделу выбирает её OE до запроса цен. Новые предложения с наценкой 20% выводятся отдельно. Проверять поиск во всех разделах по карточке, цену только у точного совпадения категории/бренда/артикула, отзыв OE или аналога во время запроса, пустой ответ и сбой. Сверять технику, совместимость, аналоги, наличие, корзину и историю. Учебная доставка создана seedSandbox, это не покупка |
| Страховщик #/insurance, техосмотр #/inspections | insurer, insuranceFlow → insuranceQuoteFlow, /api/insurance/requests | Заявка → варианты → выбор → документ. Проверить владельца и назначенного партнёра. Доступность API не подтверждает выпуск полиса |
| ТехБаза #/techbase, гостевой #/explore/tech, коды #/tech | techbase, publicTechBase, trakbot → /api/techbase, domain/sharedDtc*, miniSharedTechBase | Сверить модель, год, блок, версию материала. Публичная и закрытая выборки различаются |
| ТракБот, эфир, переписка | trakbot, driverAir, order → trakbot, driverAir, chat | Сверить адресата, ограничения доступа и повторную отправку. Внешняя модель на локальном стенде отключена |
| Поддержка, уведомления, гарантия | support, warrantyClaims → support, /api/support, /api/orders | Создать обращение, сверить номер, видимость и ответ после обновления |
| Модератор #/moderation, админ #/admin, сотрудники #/platform-staff | moderatorDesk, admin, platformStaffPilot → moderation, http/*Routes | Проверить спор и журнал действий. Отдельно убедиться, что модератор не получил финансовые полномочия администратора |

### Точные справочные номера предоставленных каталогов

Обычная строка магазина → `ShopService.search` → `shopSuppliedExact.ts` → 43 проверенные карточки из `supplied-exact-references.json`. Отдельное поле `catalogReferences` не участвует в цене, остатке, галерее или корзине; действующие локальные товары сохраняют проверку продаваемости. Гаражные и технические фильтры исключают справку. Печатные номера TangDe и три подтверждённых написания LUZAR не расширяют общие VIN/SQL-правила. [Разбор партии и источники](SHOP_SUPPLIED_EXACT_2026-12-28.md). Серверные проверки: `shopSuppliedExact20261228.test.ts`, `shopSuppliedReferenceView20261228.test.ts`; браузер: `shop-supplied-exact-20261228.mjs`.

## Приложения

**Mini · J1939 двигателя (#447)** — MiniEngineNetwork.kt → MiniSelectedSae → MiniAutoRead. Фильтр по исполнению ЯМЗ и Cummins CM2150C. Указанный диапазон лет ограничивает поиск, схема шасси и кабель подтверждаются для каждого сеанса. Для круглого Type I допускается только C/D через переходник на 6/14 при 250 кбит/с. Для ЯМЗ нужна одна проверенная скорость. Проверки в MiniEngineNetworkTest.

[Mini · офлайн-расшифровки J1939 и Scania, профили и источники](../mini-diagnostic/docs/offline-dtc-394-dec28.md)

**TrakSOS Android** — ru.traksos.app, отладочный вариант с суффиксом .preview. [Gradle](../android/app/build.gradle.kts) задаёт APP_URL. [MainActivity](../android/app/src/main/java/ru/traksos/app/MainActivity.kt) управляет WebView, локальными ресурсами, уведомлениями и вызовами. [Мост](../web/src/native.ts) связывает оболочку с интерфейсом. [Сборка](../.github/workflows/android-pr-check.yml) переносит web/dist в assets/www. При старом виде сравните SHA APK, набор assets, сервер и кэш. #/android-review показывает оформление. Действия проверяйте в авторизованном WebView. Проверить «Назад», клавиатуру, сворачивание, возврат из уведомления, блокировку и обновление поверх предыдущей подписи.

Mini · J1939 → Урал → 5557, 44202 или 43206. Для 2016–2026 годов MiniAdditionalJ1939 показывает конкретные исполнения ЯМЗ-53622-10 из [заводской таблицы](https://shop.uralaz.ru/upload/iblock/5bd/5bddf8c47682eb5fb2d31eb96bb05b83.pdf#page=5). Годы ограничивают выбор. Подтвердите исполнение, сеть диагностики, кабель и одну скорость по документации шасси. Ответы DM1/DM2 на машине ещё не проверены. Оба пути выбора проверяет MiniNinePinReadTest.

**Mini · режимы чтения и результаты** — на выборе техники доступны автоматический, фирменный и J1939 режимы с общим каталогом марка/модель/год. MiniReadBranch не разрешает незаметно заменить фирменный маршрут сетевым или наоборот. Выбор режима не отправляет команды, состояние текущих результатов создаётся отдельно. MiniScanPanel группирует блоки по системам, сохраняя исходные ключи и адреса линий, неизвестные отдельно; полный список ошибок остаётся в карточке конкретного ЭБУ. MiniOemCoverageIndex показывает существующие профили в выборе марки/модели/года и переиспользует один маршрут для связанных годов; MiniSharedEcuCandidates группирует точные именованные варианты EDC из TruckFamilyReferenceCatalog между марками, сохраняя исходные привязки и не разрешая TX по названию. MiniReadBranchTest проверяет границы режимов, сохранность идентичности, повторное применение существующих маршрутов и разделение кандидатов ЭБУ. MiniReadCatalog и MiniSeriesSelectionDialog: список марок, серий, годов и при необходимости точной комплектации, без отправки команд при выборе. MiniVehicleSeriesCatalog сохраняет исходные ключи всех моделей; группа не становится идентификатором ЭБУ. MiniSelectedSae: отдельный экспериментальный SAE J1939 для Scania G/P/R 2009–2016, только 250 кбит/с после подтверждения схемы и кабеля (не доказательство SAE-ответов); другие машины используют свои обоснованные варианты. Выбор линии и согласие журналируются, неподтверждённые варианты не активируются. MiniVehicleSeriesCatalogTest и MiniSelectedSaeTest проверяют сохранность идентичности и границы режимов. MiniOemBlockCards: выбор доступного блока до чтения, справочные блоки и нереализованные операции видны как disabled. Общий опрос в OEM недоступен при отсутствии читаемых профилей. MiniNetworkCoverageIndex разделяет привязанные маршруты, варианты с проверкой комплектации и неподключённые модели; в явных ветках недоступные марки/модели/годы затенены. Отдельный технический/ручной путь сохраняется. MiniHdReadGuide.forRespondingNetwork предлагает стандартные группы параметров и для марок без фирменного справочника, только после ответа источника на подтверждённой сети; существующие проверки источника и маршрута сохраняются. MiniReadLifecycle: уже запущенный ограниченный по времени read-only J1939 не отменяется только из-за ON_STOP; при уничтожении экрана, реальной ошибке Bluetooth, таймауте или отказе журнала прекращается. Новая диагностика в фоне не запускается. Журнал фиксирует lifecycle, этап и подтверждение завершения каждой линии, причину сбоя. Сохранение результатов при потере питания: MiniScanState удерживает предыдущие данные при неуспешном новом чтении и помечает их неактуальными; временное исчезновение selected не меняет ключ экрана. Повтор связи выполняется на экране результатов. Единственный полный ZIP в настройках под founder grant, экспорт завершённых сеансов без разрыва idle Bluetooth. Owner trace фиксирует именованные действия, UTC и monotonic timestamps, без текста клавиатуры. MiniAdditionalJ1939: Isuzu NQR/NRR Class5 MY2021 бензин, C/D 500 через подтверждённый переходник (WTS 2020, стр. 20); ГАЗель NEXT Cummins ISF2.8, диагностика J1939 и DLC 6/14, скорость проверяется отдельно. Foton EST-M B018 6/14 указан в руководстве DI-404, J1939 упомянут в DI-130, но скорость/протокол диагностического сегмента требуют сверки; FAW J6P отдельная диагностическая CAN, Урал 4320/4320М/NEXT с ЯМЗ-536: предложение выбора J1939 6/14 с обязательной проверкой конкретной заводской схемы и скорости; ГАЗ/МАЗ ЯМЗ-530 пока источник на уровне двигателя. Не переносить на все комплектации. Ссылки: https://online.flipbuilder.com/smqd/cyky/files/basic-html/page458.html ; https://online.flipbuilder.com/smqd/cyky/files/basic-html/page184.html ; https://yard76.ru/news/elektronnyy-blok-upravleniya-dvigateley-yamz-5340-yamz-536/ . Новых транспортных команд или очистки нет.

**Mini · J1939 двигателя (#447)** — MiniEngineNetwork.kt → MiniSelectedSae → MiniAutoRead. Фильтр по исполнению ЯМЗ и Cummins CM2150C. Указанный диапазон лет ограничивает поиск, схема шасси и кабель подтверждаются для каждого сеанса. Для круглого Type I допускается только C/D через переходник на 6/14 при 250 кбит/с. Для ЯМЗ нужна одна проверенная скорость. Проверки в MiniEngineNetworkTest.

Mini · [Shacman и переходники](mini-shacman-field.md). MiniShacmanRead → MiniSelectedSae → MiniAutoRead. Сети X6000 и отдельный кабель Cummins разделены. В общем SAE выбор 3/11 вместе с 11/12 требует подтверждения развязки при каждом изменении. Проверки MiniShacmanReadTest.

**Mini · два режима диагностики (#447)**. Вход через MiniSearchDialog. Автоматический поиск подбирает MiniDriverPlan по точному ключу машины, объединяя только одинаковые способы чтения с одинаковыми условиями подключения. MiniDriverSearch последовательно вызывает штатные read-only драйверы через SppProbe. Дополнительная линия требует отдельного подтверждения, неоднозначный выбор скорости остаётся у мастера. Неподтверждённое завершение, потеря Bluetooth или ошибка журнала останавливают очередь. Проверка связи не равнозначна чтению списка DTC. Для ручного поиска и технических инструментов нужен активный связанный мастер. GET /api/mini/subscription?capabilities=diagnostics передаёт флаг manualDiagnostics, без нового ответа сервера ручной режим закрыт. Проверка в памяти до пяти минут, повторная проверка перед отправкой. Проверки в MiniDriverPlanTest. Полевую совместимость каждого исполнения проверять отдельно.

**Mini · OBD двигателя на прямой колодке 6/14 (#447)**. Диагностика → Ручной поиск → OBD, также карточка подходящего грузовика → MiniObdCanDialog → AutocomHome → MiniObdCan → журнал obdCan. После проверки CDP+ только поиск протокола, проверка 01 00 и чтение 03/07. Один ответ 01 + сервис + счётчик + точная длина. Нет очистки или перехода на J1939. 652_9_8 запускает поиск, не доказывает положение реле. Перед каждым запуском сверить шасси, разрешённый автопоиск, питание и прямой кабель. Испытана офлайн запись Actros 29/250 с 9 сохранёнными и 6 ожидающими кодами. Остальные режимы и Bluetooth требуют полевой проверки. Тесты MiniObdCanTest.

- [FAW CA6SM4 §7.4.1](https://www.scribd.com/document/801488640/CA6SM4%E7%B3%BB%E5%88%97%E5%A4%A9%E7%84%B6%E6%B0%94%E5%8F%91%E5%8A%A8%E6%9C%BA%E4%BD%BF%E7%94%A8%E7%BB%B4%E6%8A%A4%E6%89%8B%E5%86%8CV2-0) — LNG CAN1 6/14 29/500. CAN2 отдельно.
- Volvo [VECU4 VN/VHD/VAH стр. 39](https://www.volvotrucks.us/media/vtna/files/shared/body-builder/manuals/volvo-bb-section-3-vecu4.pdf#page=39) и [VN(4) стр. 49](https://www.volvotrucks.us/media/vtna/files/shared/body-builder/manuals/2026/volvo-section-3-electrical-wiring-and-connections-approved.pdf#page=49) — ISO 15765-4. Проверять комплектацию.
- Mack [PI/AN/GR/LR/TE](https://www.macktrucks.com/media/files/body-builder/2026/mack-section-3-vecu-5-1.pdf#page=95), [MD](https://www.macktrucks.com/media/files/body-builder/2024/md-section3-pdf-final.pdf#page=35), [MD VECU5](https://www.macktrucks.com/media/files/body-builder/2025/p7557-md-section3-vecu5-approved.pdf#page=43) — ISO H/L. [Isuzu 4HK1 2020 B31](https://www.isuzumex.com.mx/socioComercial/Manuales%2C%20Euro%20V/VL08%20D-Gr_4HK1_GExp_MEX/01_ENGINE_4HK1/1A%284HK1%29-Troubleshooting.pdf) — CAN H/L. Для этих схем проверять OBD по отдельной документации конкретного исполнения. Год ограничивает показ подсказки, не доказывает поддержку.

**Mini · выбор Isuzu и Daewoo, журнал по машинам (#447, #2317)**

Диагностика → Автоматический поиск → Грузовик → марка → модель. Isuzu ELF (N-серия), Forward (F-серия), Giga и Daewoo Novus. Внутри модели выбор только при различии процедур. Например, для Forward 2016 с 4HK1 есть отдельная проверка связи. Для 6HK1 и остальных версий доступна общая процедура двигателя при подтверждённом OBD. Двигатели [4HK1](https://www.isuzu.de/inet/en/Engineering/Engines/4HK1.php) и [6HK1](https://www.isuzu.de/inet/en/Engineering/Engines/6HK1.php) не определяют разъём. MiniDriverPlan.field не создаёт фиктивный год. До подключения сверить OBD CAN 6/14, питание, кабель и допустимость автопоиска по документации данного шасси. Визуального сходства колодок недостаточно. Общий вариант модели запускает только существующий общий OBD двигателя после подтверждения. J1939, фирменный 667, K-line, ABS, VIN и стирание не входят в этот поиск.

- Для двух точных проверок связи (N series 2011 4HK1TS, F series 2016 4HK1) единое подтверждение допускается при совместимости обеих процедур с одним кабелем. Сначала общие коды, затем прежняя проверка связи. Второй сеанс допустим после закрытия первого и сохранения журнала. По 667 в записи без автомобиля были ответы *255, подтверждения списка неисправностей нет.
- Внутри Forward есть один отдельный выбор для американской F-Series MY2022–2023 с Cummins B6.7. [Бюллетень Isuzu IB22-X-002A](https://static.nhtsa.gov/odi/tsbs/2022/MC-10218929-0001.pdf) указывает HD OBD 9 pin, двигатель, TCM, EBCM и Mimamori в IDSS. Таблица [Type II, стр. 4](https://opusivs.com/wp-content/uploads/2023/12/DrewLinQ_Industry_Connectors_Reference_OpusBranded.pdf#page=4) даёт CAN1 C+/D− 500 кбит/с. Для пилота владелец сверяет по схеме именно эту диагностическую линию, раздельные пары и совместимый переходник CDP+ C→6, D→14. Цвета колодки недостаточно. Доступ через IDSS не гарантирует ответы DM1/DM2. Год внутри диапазона не подставляется. Индекс сеансов использует ISUZU_F_B67.
- MiniFieldNetwork использует общий запрос активных ошибок и при полном ответе запрос сохранённых. В сводке двигателя, КПП и тормозов выделяются отсутствие ответа и неполное чтение. В карточках остаются все ответившие адреса, в том числе неизвестные. Роль источника не доказывает марку ЭБУ. MiniFieldNetworkTest проверяет это на имитации, включая несовпадение источников DM1/DM2. Приёмка на машине остаётся отдельной.
- Сохранён узкий вариант J1939 для американского [NQR/NRR Class 5 MY2021 PSI](https://dejana.com/wp-content/uploads/2020/04/WTS20-Isuzu-chassis-update-presentation.pdf#page=20) с переходником с C/D. На схеме видны ECM, TCM Allison, ABS ZF, PIM и панель. На этом исполнении 7/9 отдельного 10-контактного разъёма обозначены ISO-CAN. [Отдельный 10-контактный Yazaki](https://www.opusivs.com/wp-content/uploads/2023/12/DrewLinQ_Industry_Connectors_Reference_OpusBranded.pdf#page=11) на некоторых Isuzu несёт J1939, а диагностика выбросов идёт через OBD II. Назначение разъёма зависит от версии. Для [NQR75, B-79, стр. 6E-35](https://truckstandard.ru/media/PDF/4HK1_NQR75_ENGINE_CONTROL_SYSTEM.pdf#page=35) 6, 14 и 16 не задействованы, контакт 7 — Keyword. Не считать эту колодку подходящей для прямого подключения. [Пример B31 с CAN у Euro 4](https://www.scribd.com/document/341329864/manual-nqr-pdf) не распространять на все машины.
- После ответа CDP+ ISO 15765-4, проверки 01 00 и получения списков 03/07 MiniIsuzuField читает только объявленные ЭБУ 01 01 (CHECK и число кодов) и 01 0C (моментальные обороты). [Формат параметров](https://www.omniinstruments.co.uk/wp-content/uploads/2025/02/File-1440051195.pdf#page=40). Команды и ответы воспроизведены из записи Actros. Совместимость с Isuzu предстоит проверить. Ошибка параметра не аннулирует уже полученные коды. Настройки → Скачать журнал, передать один ZIP даже при отказе. В журнале сохраняются выбранный вариант, команда, ответ, скорость и маска поддержанных PID при наличии.
- [Daewoo Novus](https://tata-daewoo.com/eng/product/novus_1) — только условный общий OBD. [Примеры разных подключений](https://geoningsystem.pl/lsuite/pinouts/ENU_144300K201_20.php) указывают на CAN и K-line. Jaltest подтверждает чтение ошибок AS Tronic и ABS/ASR для [Doosan](https://www.jaltest.com/en/coverage/17/1/161/7126/truck/tata-daewoo/novus/) и [FPT Euro 6](https://www.jaltest.com/en/coverage/17/1/161/6703/truck/tata-daewoo/novus-euro-6/). Сеть, пара, скорость и ответы на общие DM1/DM2 через CDP+ не установлены. [ZF AS Tronic §3.5](https://www.scribd.com/document/912840469/ZF-as-Tronic-Technicians-Manual) описывает J1939-73 и K-line с разными возможностями. Справка не включает запросов к этим блокам. Предупреждение перед подключением основано на [Ultra Novus DE/DV, схемы 34 и 35, стр. 92 и 98](https://manuals-free.com/uploads/files/2021-04/1618836270_daewoo-ultra-novus-electric.pdf#page=96). Для ABS D-Basic K/L идут на 8/5, массы на 12/13. Внешне похожий разъём несовместим с прямым стандартным OBD. Для автопоиска Novus требуются подтверждения стандартного кабеля и диагностической линии по схеме, оба сбрасываются после каждой попытки.
- Для [FTR 4HK1 США 2018–2021](https://static.nhtsa.gov/odi/tsbs/2021/MC-10203919-0001.pdf) учтены Y-кабель и требование Allison DOC для TCM. Подключение B6.7 не переносится на 4HK1 или 6HK1. В записи 123.pcapng попытка ABS ESC F 2016 использовала 619 на линии 07 и завершилась No respons. Привязка к J1939 отсутствует.
- После получения списков через общий OBD для точных исполнений ELF 2011 4HK1TS и Forward 2016 4HK1 в карточку кода добавлена отдельная справка по [таблице 4HK1 2020](https://www.isuzumex.com.mx/socioComercial/Manuales%2C%20Euro%20V/VL08%20D-Gr_4HK1_GExp_MEX/01_ENGINE_4HK1/1A%284HK1%29-Troubleshooting.pdf#page=52). Код не определяет мотор или год. В общем варианте после чтения кнопка «Сверить коды по двигателю» показывает совпадения справочников 4HK1 для ELF и 4HK1 или [6HK1 2008–2009](https://www.scribd.com/document/545215555/Isuzu-Engine-Control-System-6HK1-Model-2008-2009-MY-F-G-Series-Workshop-Manual) для Forward. Она появляется только при совпадении. Первичные статусы и данные не изменяются. К Novus и J1939 эти подсказки OBD не применяются.
- В результатах J1939 для двух вариантов Isuzu показаны активный и сохранённый списки для каждого ответившего блока. В полном отчёте SA показан в шестнадцатеричном виде. Роль источника предположительна. Ни один код не выбирает маршрут или дополнительную команду.
- Для текущего опроса Isuzu и Daewoo на экране результата доступно «Сохранить результат» до перехода к следующей машине. MiniFieldReadout.resultText создаёт TXT по выбранной машине и номеру попытки, даже если список получить не удалось. Файл пишется только по выбору пользователя в системном диалоге Android. Текст содержит статусы и коды с пояснениями без технических записей, свободного текста, VIN, идентификаторов адаптера, истории и сведений других попыток. Полный ZIP из настроек требует активного доступа владельца. В изолированной тестовой сборке он недоступен.
- В ZIP владельца файл vehicle-blocks.csv содержит отдельные строки по опросу, блоку, списку и коду. При сравнении используйте attempt, vehicle, channel, sa_hex и list. Для OBD адрес пустой. В J1939 DM1 и DM2 сохраняются отдельно, SPN, FMI и OC идут в десятичном виде. Для OBD отдельно идут STORED и PENDING. ZERO допускается только при явно полученном пустом списке и успешном сеансе. COUNT_ONLY означает старую запись без перечня кодов. PARTIAL, NO_REPLY, NOT_RECORDED, NO_DATA и UNCONFIRMED не означают отсутствие ошибок. Неизвестный адрес сохраняется как UNKNOWN. Некорректные страницы и сеансы не склеиваются. Из списка кодов в экспорт не попадают строковые ответы адаптера и идентификаторы.
- Номер опроса V и восемь символов создаётся на каждый запуск в этих моделях. Обе стадии одного запуска используют один номер. В режиме владельца в «Настройки → Скачать журнал» добавлен vehicle-attempts.csv с номером, серией, статусом сеанса, подтверждёнными параметрами OBD и количеством кодов. Пустое поле означает отсутствие данных. Сырые ответы остаются в autocom.txt. В CSV нет произвольных подписей или VIN. Перед передачей ZIP проверьте сырой журнал на идентификаторы. Кнопка «Следующая машина» сбрасывает выбор, результат и подтверждение, сохранённый журнал остаётся.
- При автоматическом чтении OBD на Isuzu и Novus MiniFieldReadout отдельно отмечает полученные U0101, U0103, U0121, U0129, U0132, U0140, U0155, U0167. Это [коды потери связи](https://www.obd-codes.com/trouble_codes/obd-ii-u-network-codes.php) из ответа OBD. Они не добавляют ответившие блоки, адреса, попытки чтения или новые маршруты. Для ELF и Forward при P0545, P0546, P2032, P2033 показано предупреждение о разной нумерации датчиков температуры выхлопа в общей таблице и руководстве 4HK1 MY2020. В общем Forward варианты P2456 (обучение датчика перепада давления DPD у 6HK1) и U0110 также выводятся с предупреждением. У [F/G 6HK1 MY08–09, Flash 87](https://pdfcoffee.com/isuzu-engine-control-system-6hk1-model-2008-2009-my-fampg-series-workshop-manual-pdf-free.html) код связан с приводом турбины, общее значение связано с управлением тяговым электродвигателем.
- [EHCU Isuzu 4HK1 Euro V, раздел 18B, с. 27–28](https://www.isuzumex.com.mx/socioComercial/Manuales%2C%20Euro%20V/VL08%20D-Gr_4HK1_GExp_MEX/04_BRAKE/18B%28%29-en.pdf#page=28) имеет два интерфейса. 25/15 идут на J1939, 32 на DLC 7 по Keyword 2000. Выбор линии 07 при двух безответных стендовых инициализациях F 2016 ABS/ESC не доказывает тождество версии или возможность чтения кодов. Для [ECM 4HK1, с. 1A-10/11](https://www.isuzumex.com.mx/socioComercial/Manuales%2C%20Euro%20V/VL08%20D-Gr_4HK1_GExp_MEX/01_ENGINE_4HK1/1A%284HK1%29-Troubleshooting.pdf#page=11) документированы отдельная диагностическая CAN на 6/14 и другая CAN между блоками.
- MiniFieldVisitTest проверяет выбор моделей и раздельную индексацию сеансов. MiniIsuzuFieldTest проверяет все четыре сочетания CAN, отказ от неизвестной сети, отсутствие вымышленного года, изоляцию точных профилей, разрыв, статусы и счётчик. Ручной поиск по-прежнему требует подтверждённой роли.

**Mini · применимость 6/14 по машине (#447, #2317)**. MiniObdApplications → MiniObdVehicle.offer → MiniDriverPlan → MiniObdCan. В таблице 67 сочетаний марки, модели и года из 16 модельных групп. Это границы подсказок, включая пересечения с прежним каталогом. Дополнительные названия для водителя не меняют исходные ключи, фирменную диагностику и список J1939. Варианты одного года с одинаковыми условиями опроса объединены. Подтверждение исполнения и штатного кабеля требуется до запуска. Режимы охватывают общие ошибки двигателя и выбросов. Поиск *652_9_8 сам по себе не подтверждает положение реле. При расхождении скорости или заданной разрядности запросы к ЭБУ блокируются. Даже на совпавшем канале для чтения 03 и 07 нужен корректный ответ на 01 00. Проверка 67 сочетаний, исключений, четырёх вариантов CAN и отрицательных ответов в MiniObdApplicationsTest и MiniObdCanTest. Только запись Actros воспроизводилась по реальным ответам. Остальные сочетания требуют проверки с машиной.

| Исполнение | Условия и источники для сверки |
| --- | --- |
| Volvo VN, VNL, VNR, VNX, VHD, VAH | Северная Америка, выпуск 2021–2024, VECU5, D11 или D13, OBD13. [Начало VECU5](https://www.volvotrucks.us/media/vtna/files/shared/body-builder/manuals/2023/maint-1567837-volvo-section-3-vecu5-updates.pdf#page=1), [контакты 6/14 ISO и 3/11 SAE](https://www.volvotrucks.us/media/vtna/files/shared/body-builder/manuals/2024/volvo-section3-vecu5-final.pdf#page=42). В переходном году проверять поколение по шасси. |
| Mack Pinnacle, Granite, TerraPro, LR, Anthem | Северная Америка, дизель MP7 или MP8, только VECU4 и OBD13 в добавленных годах. [Схема Mack](https://www.macktrucks.com/media/files/body-builder/2024/mack-section3-vecu4-pdf-final-1106.pdf#page=79), [назначение обеих сетей](https://www.dgtech.com/wp-content/uploads/2017/09/DPA5_User_Manual.pdf#page=37), [500 кбит/с и исключение Cummins у Volvo/Mack](https://www.macktrucks.com/parts-and-services/support/premium-tech-tool/order-ptt/). Между 11 и 29 битами выбирает адаптер. |
| Грузовые фургоны | Вторичные данные. Точные комбинации годов и дизелей по [таблице OBD](https://www.obdadvisor.com/wp-content/uploads/2022/07/OBD2-Protocols-List-Suggested-By-Manufacturers.pdf), с проверкой по схеме конкретной машины. Не переносить на соседний год или кузов. |
| IVECO Daily, Citroën Jumper | Daily 2012, 110 л.с., 29/250 по таблице, [распиновка Daily](https://vehicles.ruptela.com/vehicle/940). FMS не подтверждает OBD. Jumper 2013, 2.2 HDi 115, 29/500, [соединение Euro 5](https://www.a-a.de/images/anleitungen/tempomat_und_speedlimiter/1603279_Rev._1.3.pdf#page=3). У примера схемы есть ограничение по DPF. |
| Ford Transit, Sprinter W906, Renault Master III | 11/500 только для перечисленных в коде дизелей. [Измерение Transit](https://modales-project.eu/wp-content/uploads/2021/09/MODALES_D4.1_Recommendations-for-a-broader-use-of-OBD_v1.0_WEB.pdf#page=30), [контакты Ford](https://wiki.abrites.com/ford-mazda/obdii-pinout), [комплектации Sprinter](https://profidiag.hu/wp-content/uploads/compatibility_list/Mercedes_Smart_compatibility.pdf#page=5), [разъём Sprinter](https://diysprinter.co.uk/reference/2007-sprinter-wiring-information.pdf#page=470), [контакты Master III](https://proces.tr/en/installation-guides/renault-master-3-2010-2019/). |

Противоположный случай — [ГАЗель Cummins ISF2.8s3129T](https://www.multitronics.ru/info/protocols/). На 6/14 описан J1939. Совпадение контактов не добавляет ISO 15765-4.

**Mini Diagnostic** — отдельное приложение ru.traksos.minidiagnostic. [Код](../mini-diagnostic/app/src/main/java/ru/traksos/minidiagnostic) → MainActivity → AutocomHome → MiniSelectedRead. Марка, модель и год ограничивают профили. Адресный опрос, проверка связи и сетевое чтение дают разные доказательства. Scania G, R, P 2009–2016 → ScaniaS6 (семь адресов из записи и двадцать кандидатов по полному ID, CAN 250, идентификация перед чтением). Actros MP3 2009–2013 → семь адресных списков. Расширенные годы и варианты Knorr с другим окончанием идентификатора экспериментальны, Knorr TEBS через ISO 7638 → KnorrRead. Оба пути используют Bluetooth SPP и журнал. В Scania можно выбрать один из тех же 27 адресов независимо от ответа двигателя. Точные короткие имена G/P/R и обозначения семейств используют тот же профиль в пределах заданных годов. Выбор года оставляет на экране оба действия. MiniScaniaRead передаёт результаты по мере чтения, пустой список подтверждается только после ответа на закрытие. Локальная история и импорт TXT используют одинаковую проверку последовательности Scania и Knorr. В пакетном опросе Actros MP3 расхождение двух корректных ответов MR или полный нерасшифрованный список позволяют пропустить один блок только после штатного закрытия и двух свободных статусов. Ручной выбор сопряжённого адаптера сохраняет проверку CDP+ и прошивки даже при изменённом имени. BluetoothReadingHistory → MiniFamilyHistory восстанавливает ответы Scania и Knorr из журнала. MiniFamilyRoutes сравнивает импорт USB и диалоги TX/RX с записями Scania и Knorr, 29 общими адресами Volvo / Renault, двумя профилями Volvo TPM и SEM и 17 заголовками MAN и 27 сочетаниями полных CAN ID Scania 500 кбит/с (только наблюдение, без декодирования по S6). Для двух записанных вариантов 500 кбит/с с дополнительными полями подтверждение адаптера и отказ идентификации 0x02 отмечаются раздельно. При импорте MAN сопоставляются заголовок, адрес, тестер и длина ответа формата 18. Для Volvo / Renault учитывается встроенный запрос или эхо DID перед отдельным запросом. Закрытие связывается только с той же цепочкой на том же устройстве. Совпадение формата не подтверждает модель ЭБУ. Этот анализ не отправляет команды. При отказе открытия Actros пакет переходит дальше после двух свободных статусов. Для машины без привязки основная кнопка предлагает выбрать одну или несколько сетей J1939 на один проход по схеме машины и кабеля. MiniNinePinRead.verifiedLines ограничивает выбор одной скоростью на пару. Порядок и выбранные линии сохраняются в событиях J1939_ONCE. Подсказки Scania из каталога не подменяют идентификацию. Пропущенная авторизация Knorr может привести к отказу. Результаты воспроизведения USB не подтверждают связь по Bluetooth. Сопряжение Bluetooth не доказывает открытие канала. Проверять MiniSppForegroundService, MiniReadSessionSupervisor, AutocomTruckReadCore и AutocomLocalJournal. В журнале различать отсутствие связи, неизвестный блок, недоступную память, неизвестный код и успешный ноль ошибок. Не выдавать справочник за результат машины. Не запускать стендовые команды на автомобиле. [#447](https://github.com/shipaka/traksos/issues/447) ведёт реальные подключения, [#394](https://github.com/shipaka/traksos/issues/394) — расшифровки. [Подписанная сборка](../.github/workflows/mini-pilot-signed-candidate.yml) проверяется отдельно. При чтении J1939 Mini показывает ответы по мере поступления, разделяет одинаковые адреса на разных линиях и сохраняет их на экране при обрыве опроса. Из карточки ответившего блока можно повторить DM1 и DM2 на его настроенной линии. Ответы других линий остаются на экране. На экране прицепа SORL доступны проверка пары записанных кадров KWP и поиск по сообщению тестера. Отправки команд нет. Разбор TX и RX на экране SORL различает три сервиса KWP и отмечает нестандартные длины. TrailerSeverityRead реализует чтение ISO 11992-4 на уровне UDS. Привязка к физическому каналу CDP отсутствует.

Для Knorr TEBS через Bluetooth Mini выдерживает интервалы перед идентификацией и повторной проверкой адаптера по записи pricep1. Каждая принятая запись сразу отображается и сохраняется. На машине эти интервалы ещё не проверены.

## Сбои

| Симптом | Куда смотреть сначала |
|---|---|
| У меня есть экран, у другого чата нет | Сравнить /api/health (buildRevision, sandbox, db), /api/ready, роль, маршрут, ширину, текущую оферту и наличие объекта. Сверить service worker и чистый профиль |
| Ссылка есть, действие запрещено | 401 — сессия, 403 — роль, членство, оферта или владелец, 404 — путь или скрытый объект, 409 — состояние либо версия. Прочитать код ответа до повтора |
| Пустой магазин | Проверить TRAKSOS_SHOP_FIXTURES, settings.shop.enabled, SettingsService.applyPolicy, выбор машины, фильтры, ответ search и офлайн-кэш |
| Статус завис | Проверить GET обеих сторон, событие в order_events, переход orderState, таймеры и WebSocket. Перед повтором платежа или создания сверить сохранённый результат |
| Сайт жив, APK показывает другое | Сравнить APP_URL и assets/www, затем native.isApp, mobileBrowser.css, androidWorkspaces и порядок CSS в main.tsx |
| Mini не видит блок | Записать версию, выбранную машину, фазу подключения, профиль, запрос и ответ. Сохранить журнал до переподключения. Не публиковать VIN, токены, телефоны и необработанные логи |

## Приёмка

На запущенном локальном стенде в другом терминале выполните команды ниже. Снимки хранятся вне репозитория. При отсутствии встроенного Chromium задайте CHROMIUM_PATH.

```sh
npx playwright install chromium
REVIEW_OUTPUT=/tmp/traksos-review node --import tsx e2e/review-cabinets.mjs
npm run typecheck
npm run build
```

[Браузерная проверка](../e2e/review-cabinets.mjs) покрывает гостя, 12 входов на 390 и 1440 px, учебные черновики при первом входе и поиск товаров клиента. Для проверки первичного экрана нужна свежая учебная база. Для каждой правки дополните маршрут действием, повторным чтением и отказом чужой роли. Для сервера используйте тестовую БД по [CI](../.github/workflows/ci.yml). Перед выпуском сверить [условия релиза](../deploy/RELEASE-GATES.md).

Результаты ревизии 22.12.2026

- После [#2169](https://github.com/shipaka/traksos/pull/2169) попытка arrive из accepted возвращает 409 bad_status. Сначала сохраните depart. В [#2170](https://github.com/shipaka/traksos/pull/2170) сокращена повторная навигация мобильного браузера.
- Видимость магазина в тестовых кабинетах не открывает его гостю на VPS. Отдельно сверить [#2152](https://github.com/shipaka/traksos/pull/2152).
- Мобильный браузер не подтверждает установку APK, Bluetooth и обмен с ЭБУ. Сохранять отдельные результаты по каждому контуру в [#530](https://github.com/shipaka/traksos/issues/530).

При добавлении модуля обновите строку таблицы, маршрут проверки и ограничения. В передаче задачи укажите SHA, роль, экран, действие, результат сервера, доказательство и оставшийся блокер.

Mini · Actros MP3 → Основной модуль → Читать блок. При общем и отдельном чтении GM программа запрашивает подробности максимум для пяти кодов из списка, для которых есть запись запроса в двух эталонах (восемь разных кодов). Несовпадение кода прерывает обмен, список остаётся частичным. При повторном открытии истории Mini проверяет порядок и соответствие каждой записи исходному списку и подтверждение закрытия. При общем и отдельном чтении Scania S6 видны десять байтов каждой записи, без вывода об активности. MiniScaniaReadTest проверяет, что после отказа соседний блок не получает чужие коды и повторных запросов нет.
Mini · 429 неполных профилей. MiniIncompleteProfiles.kt разделяет 293 возможных MID, 127 идентификаторов формы CAN, 4 коротких и 5 нестандартных. Для первого опроса используются только явно выбранные схемы J1939 250. [VN/VHD](https://manualzz.com/doc/13175318/volvo-vn-and-vhd-version2-truck-service-manual) и [Type I](https://www.volvotrucks.us/volvo-premium-tech-tool/media/fragments/obd-changes-for-2016.pdf) требуют переходника C/D → 6/14. [Европейский EOBD](https://pinoutguide.com/CarElectronics/Renault_Volvo_Truck_EOBD-_pinout.shtml) указывает полярность, но не скорость. [У части DXi](https://fr.scribd.com/document/477212120/6-Gestion-electronique-DXI-pdf) 6/14 свободны. Модели и годы ограничивают показ варианта и не устанавливают наличие сети. Пользователь выбирает только известную схему. Это пробный сетевой DM1/DM2, не чтение J1587 или фирменного архива.

Mini · «Читать машину». MiniAutocomMatrix.kt содержит агрегаты 640 ключей, воспроизводимые mini-diagnostic/tools/mini_autocom_matrix.py по profiles.csv. Полные адреса Scania сопоставляются внутри 6A, SIM 1 и 250. Для X6000 см. [слайд 5](https://shacmanafrica.co.za/wp-content/uploads/2025/02/1.X6000-Basic-Electrical-Harness-positions.pdf#page=5). Только при совпадении схемы, полярности, поддержки J1939 и кабеля возможен последовательный опрос шлюза и трансмиссии. Ответы на обеих линиях не гарантированы. Повтор доступен при полном результате каждой выбранной сети, включая режим без архива. Согласие на подключение не сохраняется.

Mini · Грузовик → Читать машину → повторный выбор сетей. После полного чтения активных и сохранённых ошибок на каждой вручную подтверждённой сети Mini отмечает их в прежнем порядке. Проверьте сброс при смене машины, адаптера и уходе в фон. Подтверждение машины и кабеля всегда заново. MiniNinePinReadTest проверяет неполные ответы и подмену линии.

Mini · Грузовик → марка, модель, год → Читать машину. Выбор года не запускает обмен. MiniFirstRead и MiniReadModels определяют сеть для точного варианта. КамАЗ 65111 (с 2012) и Компас 5 (с 2023) только в исполнении «штатный OBD J1939 напрямую». Карты подтверждают пару и скорость, результат DM1/DM2 проверять отдельно. Для базового названия запросы не включаются. Неизвестный маршрут записывается в журнал, ручная настройка доступна отдельно. Проверка MiniFirstReadTest.

Mini · Scania S6. ScaniaRecordedIdentity уточняет названия семи блоков после совпадения адреса, длины и текстовых признаков ответа. Иначе остаётся прежняя подпись. Передаваемые команды и выбор маршрута не меняются. Тесты ScaniaRecordedIdentityTest используют синтетические данные.

Mini · Грузовик → выбранная машина и год → «Об ЭБУ». Идентификация, калибровки DM19 и готовность DM5/21/26 открывают существующее подтверждение SAE J1939 с отдельным выбором линии и архива. В списке групп доступен профиль ожидающих и постоянных ошибок DM6/12/23/27/28. ExtraSnapshot включает только выбранную группу после полного DM1; CdpJ1939Envelope ограничивает команды этой группой, DM1 и отдельно разрешённым DM2. CdpJ1939DiagnosticInfo и CdpJ1939EmissionInfo сохраняют адрес источника, категорию и неопределённые значения. MiniIdentityReadEntry привязывает результат к машине, системе, подписи и текущему сеансу. Нет ответа не означает ноль ошибок или отсутствие поддержки. Проверки CdpJ1939DiagnosticInfoSessionTest и CdpJ1939EmissionInfoTest используют синтетические ответы; работа новых PGN через CDP на машине ещё не подтверждена. Форматы, источники и ограничения: [пакет чтения J1939](../mini-diagnostic/docs/mini-j1939-read-more-20261227.md).

### Mini · каналы CDP+ (#447)

MiniConnectionCatalog.Plan объединяет адресные блоки, штатное чтение Scania, профили Bluetooth и отдельное предложение MiniSelectedSae. Единственный маршрут SAE подставляется до подтверждения схемы. При нескольких вариантах сохраняется явный выбор. Подстановка не запускает обмен.

MiniChannelEvidence хранит обезличенные результаты 27 попыток Scania G и сопоставляет точные открытия с мобильным журналом. Для сопоставления с MiniAutocomMatrix используются семейство, SIM, скорость и адрес ответа. Совпадение не переносит контакты или права отправки. Volvo FH4 2019 допускает последовательную проверку D13K/D16K и EBS с отдельным закрытием и подготовкой. Прицеп WABCO TEBS E через ISO 7638 использует CAN 6/7 ([документация WABCO](https://www.wabco-customercentre.com/catalog/docs/8150100933.pdf#page=41)). USB показывает отсутствие кадра после 606T для F1 и E8. Последующий список 66C принадлежит другому сеансу. Проверки в MiniChannelEvidenceTest.

Mini · Actros MP3 → Фирменное чтение → Читать машину. ActrosFieldScanTest сверяет 18 адресов по записи 28.12. По записям отобраны 14 обращений за списком после опознавания и 2 проверки связи (07 и 98). Для 1A и 32 нет подтверждения закрытия на том же адресе, оставлен архивный разбор. Для 91 сохраняется конфликт назначения. Проверка на автомобиле остаётся отдельным этапом. Справочник MR, BS и FR по отдельным блокам.

Mini · Карточка ошибки и ТехБаза → MiniFleetIndex. Общие варианты точной пары SPN/FMI отдельно от фирменных кодов. При импорте и чтении Scania приоритет сохраняют данные конкретного блока. Проверки MiniFleetIndexTest.

Mini · В разборе записи OBD выбор профиля меняет только расшифровки. До трёх ответов 43/47/4A одного блока за сеанс, один на статус. Общие коды показаны один раз со всеми статусами. При повторе статуса или неполной строке сводка отклоняется. По умолчанию используются общие OBD.
Mini · Живой OBD. MiniObdCan передаёт пояснения из выбранного профиля в MiniScanBlock. Список и карточка водителя сохраняют статус каждой строки, в том числе при прерванном чтении. Автопоиск без точного профиля использует только общие OBD. Условия применимости видны в карточке. Проверки MiniObdCanTest.

Mini #394 · Actros MP3. Сверка 17 адресных пар в ActrosFieldScanTest. Справочные варианты, без подтверждения конкретной версии ЭБУ. GM 1023/7044/7144 — [GM](https://it.scribd.com/document/556959243/Fault-code-list-for-base-module-GM), A061 и FM 6820/691E — [Actros](https://de.scribd.com/document/954820787/FEHLERCODES-ACTROS). GM B223 и уточнение FM 691E — [отчёт Delphi для Actros 2004](https://www.scribd.com/document/962715713/ACTROS-HM-050921), применимость к MP3 требует сверки. Адрес 91 только при соответствии HM, 29C9/5134/6522 — [таблица HM](https://www.scribd.com/document/704091814/Lista-kodow-usterek-modu%C5%82u-steruj%C4%85cego-modu%C5%82u-tylnego-HM). Для 691E и 6C1E значения 3D и 91 различны. Не применять к OBD.

Mini #394 · MiniObdExpansion добавляет 583 записи к MiniCommonObd. Общая расшифровка по полному OBD-коду для всех профилей, включая карточки и запись. Фирменное пояснение сохраняет приоритет. Наличие кода связи с блоком не означает поддержку прямого опроса этого блока. Источники по группам записаны в поле source. Проверки MiniObdExpansionTest.

Mini #394 · Добавлена 391 общая расшифровка OBD для подачи топлива, датчиков, наддува, электропитания и выбросов. Всего 1151 уникальный код. Проверки MiniObdExpansionTest разделяют общие P0087/P2201 и приоритетные подсказки Isuzu или Mercedes-Benz. Чтение и протоколы сохранены из #2321 (99a1909b).


Mini #394 · Справочник по протоколам. J1587 FEB2002, таблицы 2 и 6. 157 PID, 88 SID для моторных MID 128/175/183–186, 64 SID КПП MID 130, 70 SID тормозов MID 136–139/246–247. SID без MID и неразрешённые расширенные ID остаются без назначения. ТехБаза принимает MID 128 PID 100 FMI 1 или MID 136 SID 1 FMI 5. J1939 DM1/DM2 используют добавочные названия PUI с приоритетом имеющихся источников. Карточка UDS и WWH показывает только установленные поддерживаемые признаки статуса и сохраняет три байта номера. Новых запросов к автомобилю нет.



Mini #447 · MiniEngineNetwork → MiniSelectedSae → MiniAutoRead. МАЗ 4371 с ЯМЗ-53445.10 и 4381С0 с ЯМЗ-53423 требуют подтверждения диагностической пары 6/14 и одной скорости. MiniScanResult сопоставляет SA 12–14, 18–22 (десятичные) только с ответившими источниками. Тесты MiniEngineNetworkTest. Физическое чтение не подтверждено.
