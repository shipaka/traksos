package ru.traksos.minidiagnostic

/**
 * Additional, document-gated service checks. Never used by the normal index.
 * A model/year narrows the manual picker, not the ECU or the protocol on the
 * socket. Evidence and limits for each family are in docs/PROJECT_MAP.md.
 */
internal object MiniChassisServiceLines {
    private val low = CdpJ1939Route.CAN_6_14_250
    private val high = CdpJ1939Route.CAN_6_14_500
    private val onBoard = listOf(low, high)
    private val slow = listOf(low)
    private val fast = listOf(high)
    private val power = listOf(CdpJ1939Route.CAN_11_12_250)
    private const val direct = " Только штатная моторная OBD-16 с подтверждёнными H6/L14 и прямым кабелем. Исключить другие колодки и сеть ABS."
    private const val round = " Нужна отдельная 9-контактная колодка и проверенный переходник C (+) → 6, D (−) → 14 на CDP+. Не использовать прямой OBD, J1708 или другие пары."
    private const val a100 = " Только HD-OBD A100, D-CAN 250, провод 3783 H6 и 3782 L14, прямой кабель. Сверьте доступ к диагностическим сообщениям J1939-73 через VIC. При доступе только к FMS, K-линии или фирменной диагностике отмените опрос."
    private const val m240 = " Сверьте шильдик М240 и наличие сервисного J1939 для этой версии. Не подходит для М230, Р6 UDS, Bosch или MD22."
    internal data class Entry(
        val make: String, val model: String, val years: IntRange, val scope: String,
        val label: String, val check: String, val routes: List<CdpJ1939Route>
    )
    private val entries = buildList {
        addAll(MiniSupplierRoutes.entries)
        addAll(MiniFleetPorts.service)
        addAll(MiniChassisExpansion.service)
        for(fit in MiniDiagnosticPorts.typeOne)
            add(Entry(fit.make,fit.model,fit.years,"TYPE1_"+fit.code,fit.title,
                fit.note+" Только основная чёрная Deutsch 9 Type I с подтверждённой J1939-73 на C/D, 250 кбит/с. "+
                "Исключить J1708, Type II, 6 контактов, телематику, F/G и H/J."+round,slow))
        for(fit in MiniDiagnosticPorts.japan)
            add(Entry(fit.make,fit.model,fit.years,fit.code,fit.title,fit.note,onBoard))
        add(Entry("Mack","Titan",2014..2016,"MACK_TD_OBD13","TD Titan · MP10 · OBD13",
            MiniDiagnosticPorts.TITAN,listOf(CdpJ1939Route.CAN_3_11_250)))
        // The short index retains the same 740.65-240 and ECU check as the long one.
        val ms61=MiniSupplierRoutes.entries.single { it.make=="КамАЗ" && it.model=="53205 · Bosch MS6.1" }
        add(ms61.copy(model="53205"))
        fun row(make:String, names:String, years:IntRange, scope:String, label:String,
                note:String, routes:List<CdpJ1939Route>) {
            for(model in names.split('|')) add(Entry(make,model,years,scope,label,note,routes))
        }
        // DAF BBI 2012 §12.34. LF/CF65 uses D358L, CF/XF uses D358.
        // Do not apply a Euro VI diagram or infer brake access from the CAN pair.
        fun daf(keys:String, equipment:String, vic:String) {
            row("DAF",keys,2008..2012,"DAF_A100_"+vic,
                equipment+" · "+vic+" · A100",
                "Только "+equipment+" Евро-4/5. Сверьте "+vic+" B12/B06. Не для Euro VI, NGD или XF106."+a100,slow)
        }
        daf("LF","LF45 или LF55","D358L")
        daf("LF45|LF 45","LF45","D358L")
        daf("LF55|LF 55","LF55","D358L")
        daf("CF65|CF 65","CF65","D358L")
        daf("CF75|CF 75","CF75","D358")
        daf("CF85|CF 85","CF85","D358")
        daf("XF|XF105|XF 105","XF105","D358")
        daf("CF","CF65","D358L")
        daf("CF","CF75 или CF85","D358")
        row("Tatra","Phoenix",2012..2014,"PHOENIX_A100","DAF MX · VIC-3 · A100",
            "Только гражданский Phoenix по руководству 02.2012, MX DMCI, VIC-3 D358 B12/B06. Исключены Euro VI и другие платформы."+a100,slow)

        for(fit in MiniChassisApplications.maz)
            row("МАЗ",fit.model,fit.years,fit.scope,fit.label,fit.check+direct,onBoard)

        // 5440В9-3902002 РЭ, tables 1.1–1.10, fig. 3.2.1, and 6501В9 supplement.
        // Keep Cyrillic В separate from Latin B. Exact engine labels matter.
        for(base in listOf("5340","5440","6312","6430","6501")) {
            for((suffix,engine) in listOf("В7" to "6511","В9" to "651")) {
                val model=base+suffix
                row("МАЗ",model,2013..2026,"MAZ_EDC7_"+engine,"ЯМЗ-"+engine+" · Bosch EDC7",
                    "Только МАЗ-"+model+" Евро-4 с ЯМЗ-"+engine+" и Bosch EDC7. Проверьте колодку ЭСУ двигателя. При наличии только K-линии или диагностики Bosch по ISO этот выбор не подходит."+direct,onBoard)
            }
        }
        val suffixes=listOf("8520","8580").flatMap { spec ->
            listOf("000","002","030","031").map { end -> "5440С5-"+spec+"-"+end }
        }
        row("МАЗ","5440С5|"+suffixes.joinToString("|"),2021..2026,"MAZ_TRACTOR_53603","ЯМЗ-53603.10 · тягач",
            "Только тягач 5440С5-8520 или 5440С5-8580 с окончанием 000, 002, 030 или 031. ЯМЗ-53603.10, Евро-5. Не для 5440С9 и ЯМЗ-653."+direct,onBoard)
        row("МАЗ","5340С5|6312С5-8525-012",2021..2026,"MAZ_RIGID_53603","ЯМЗ-53603 · шасси",
            "Только грузовое шасси Евро-5 с подтверждённым ЯМЗ-53603. Сверьте маркировку ЭБУ и наличие моторной диагностики. Не применять к Weichai."+direct,onBoard)
        row("МАЗ","5516|5516Х5-481-000|5516Х5-480-050",2014..2026,"MAZ_65853_M240","5516Х5 · ЯМЗ-65853 · М240",
            "Только самосвал 5516Х5-481-000 или 5516Х5-480-050 с ЯМЗ-65853 Евро-4."+m240+direct,onBoard)
        row("МАЗ","6425|6425Х9-450|6517|6517Х9",2014..2026,"MAZ_6585_M240","ЯМЗ-6585 · М240",
            "Только гражданский грузовик 6425Х9-450 или 6517Х9 с ЯМЗ-6585. Исключить другие двигатели и кабины с иной колодкой."+m240+direct,onBoard)
        row("МАЗ","6317|6317X5-471-001|6317X5-482-001|6317X5-490-000|6317X5-491-050",2014..2026,
            "MAZ_6317X5_M240","6317X5 · ЯМЗ-65853 · М240",
            "Только гражданское грузовое шасси 6317X5-471-001, -482-001, -490-000 или -491-050 с ЯМЗ-65853."+m240+direct,onBoard)
        row("ГАЗ","3309|3308",2017..2019,"GAZ_53443","ЯМЗ-53443 · Евро-5",
            "Только грузовое шасси указанного семейства с ЯМЗ-53443 Евро-5 по ОТТС МТ02.00494.Р3И1. ММЗ Д-245 и старая 12-контактная колодка исключены."+direct,onBoard)
        row("ГАЗ","ГАЗон NEXT City",2020..2020,"GAZ_CITY_53443","C41R33-000010 7DA · ЯМЗ-53443",
            "Только грузовое шасси ГАЗон NEXT City C41R33-000010 7DA с ЯМЗ-53443. Не для пассажирской ГАЗели City и не для Cummins."+direct,onBoard)

        // Sinotruk 712-99192-1322 sheet 9. Never substitute D-CAN 6/14 (UDS).
        row("SITRAK","C7H",2020..2021,"C7H_FULL_NANO_2020","Full Engine / NANOBCU · P-CAN",
            "Только C7H без VCU по схеме 712-99192-1322 от 17.12.2020, лист 9. XOBD 11H (KC) и 12L (KD), P-CAN 250, прямой кабель. Подтвердите доступ к DM1/DM2. Не использовать D-CAN 6/14, вариант с VCU, MAX или C9H.",power)

        // Aumark BJ1099 manual 61-150: C10. This is wiring evidence only.
        row("Foton","Aumark|BJ1099",2017..2017,"AUMARK_C10_ISF","BJ1099 · Cummins ISF 3.8 · C10",
            "Только грузовой BJ1099 Евро-5, Новая Зеландия, ISF 3.8. Схема 61-150 указывает C10, H6 (RW) / L14 (LY). Она не определяет протокол. Нужна отдельная документация о диагностике J1939-73 на C10. Исключить BJ1051, BJ1079 и Auman."+direct,onBoard)
        row("Avia","D60|D75|D90|D100|D120",2007..2010,"AVIA_ISB_E4","Cummins ISB · Евро-4 · Type I",
            "Только грузовое исполнение Евро-4 с Cummins ISB и отдельной моторной розеткой Deutsch Type I J1939 250. На D120 под вещевым ящиком сверить позицию 2. Исключить 6 контактов, ABS и J1708."+round,slow)

        // UENR1838 fig. 89. Isuzu H has a different connector from GMLAN.
        row("Caterpillar","CT660",2012..2016,"CT660_1386","Колодка 1386 · C/D",
            "Только CT660 с колодкой 1386 под замком со стороны водителя по UENR1838, рисунок 89. Проверьте тип I и J1939 250. Не для CT610/630."+round,slow)
        row("Isuzu","H series",2007..2008,"ISUZU_H_US","США · H-Series · Deutsch C/D",
            "Только американская H-Series с отдельной чёрной колодкой CAN Type I для J1939 250. Для 2008 г. сверить LF6/LF8, C 2361 и D 2362. Колодка GMLAN на 16 контактов, N- и F-серия исключены."+round,slow)
        val western=" Только прежняя архитектура 4700L, 4800, 4900 или 6900 по Western Star 1A-22. Не для X-Series."
        row("Western Star","4700|4800|4900|6900",2012..2015,"WSTAR_1A22_I","Type I · основной порт",
            "Проверьте J1939 250 на основном чёрном порту Type I."+western+round,slow)
        row("Western Star","4700|4800|4900|6900",2016..2022,"WSTAR_1A22_II","Type II · основной порт",
            "Проверьте J1939 500 на основном зелёном порту Type II. Не для дополнительной колодки 250."+western+round,fast)
        row("Western Star","4700 ENH",2016..2022,"WSTAR_1A23_ENH","ENH · Type II · основной порт",
            "Только 4700 ENH по Western Star 1A-23. Основной порт Type II для J1939 500. Исключить дополнительный разъём 250 и центральный шлюз."+round,fast)

        // A separate SAE choice for ECB is available only if J1939-73 is confirmed.
        // Directive 2005/78/EC, 6.8, also permits a different OBD implementation.
        fun ecb(models:String,equipment:String,tag:String) {
            row("IVECO",models,2007..2013,"IVECO_ECB_"+tag,"J1939 · "+equipment+" · ECB",
                "Только "+equipment+" Евро-4/5 и отдельная EOBD ECB 250 с подтверждёнными DM1/DM2. Исключить ISO 15765-4 без J1939-73, VDB, 30 контактов и Euro VI."+direct,slow)
        }
        ecb("Eurocargo|Eurocargo Euro 4/5|Eurocargo ML Tector|120E18","Eurocargo Tector","TECTOR")
        ecb("Stralis|Stralis AS Euro 4/5|Stralis AT/AD Euro 4/5","Stralis BC2 Cursor","BC2")
        ecb("Trakker|Trakker Euro 4/5","Trakker Cursor","TRAKKER")

        // No ISO 27145, DoIP or vehicle bus inference. Markets are intentionally disjoint.
        fun china(make:String,models:String,tag:String,engine:String) {
            row(make,models,2021..2026,"CN6_"+tag,"J1939 · КНР · "+engine,
                "Только внутренний рынок КНР, дизель China VI (国六) по GB 17691-2018. Исполнение "+engine+
                ". Сверьте полный код шасси, мотор и сервис J1939-73 с DM1/DM2, одну скорость по схеме конкретной машины. "+
                "Исключить экспорт, газ, WWH-OBD, DoIP, телематику, сети 1/9, 3/11 и 11/12. Марка и экологический класс протокол не определяют."+direct,onBoard)
        }
        china("FAW","J6P","J6P","6×4 · CA6DM2-46E6")
        china("FAW","J6L","J6L","4×2 · CA6DH1-24E6")
        china("FAW","J6M","J6M","8×4 · CA6DM3-56E6")
        china("FAW","JH6","JH6","6×4 · WP13.550E62")
        china("Dongfeng","GX|DFH4180","GX","GX DFH4180 · 4×2 · Z14-560")
        china("Dongfeng","KX","KX","6×4 · Z14NS6B560")
        china("Dongfeng","KL","KL","8×4 · DDi90E430-60")
        china("Dongfeng","KC","KC","8×4 · DDi75E350-60")
        china("JAC","K5","K5","8×4 · YCK08350-60")
        china("JAC","K7","K7","4×2 · X12NS6B490")
        china("Chenglong","H7","H7","6×4 · WP10.5H430E62")
        china("Shacman","L3000","L3000","6×2 · WP6H245E61")
        china("Shacman","M3000","M3000","New M3000 · 6×4 · WP12.460E62")
        china("Shacman","M3000S","M3000S","6×4 · WP9H350E62")
        china("SITRAK","C5H","C5H","ZZ4186N361GF1 · WP8.350E61")
        china("SITRAK","C9H","C9H","8×4 · MC13H.57-61")
        china("HOWO","TH7","TH7","6×4 · MC13.54-61")
        china("HOWO","T5G","T5G","миксер 8×4 · MC07.34-60")
        china("HOWO","TX7","TX7","TX7 PRO · 6×4 · MC11H.46-61")
        china("Foton","Auman GTL","GTL","6×4 · WP12.430E62")
        china("Foton","Auman ETX","ETX","New ETX · BJ3313Y6GRL-06 · WP8.350E61")
        china("Foton","Auman EST","EST","8×4 · X13NS6B520")
        china("Foton","Auman Galaxy","GALAXY","BJ4259Y6DHL-12 · X13NS6B580")
        fun europe(make:String,models:String,engine:String,tag:String,years:IntRange){
            row(make,models,years,"EU6_"+tag,"J1939 · "+engine,
                "Только европейский грузовой дизель Euro VI по Правилам ООН 49, "+engine+
                ". Нужна отдельная схема диагностического порта с J1939-73, DM1/DM2 и скоростью для данного шасси. Исключить ISO 27145, DoIP, FMS, газовые и электрические версии."+direct,onBoard)
        }
        europe("Renault Trucks","D210","D · DTI 5 · 210 л.с.","D210",2019..2023)
        europe("Renault Trucks","D250","D · DTI 8 · 250 л.с.","D250",2019..2023)
        europe("Renault Trucks","D280","D · DTI 8 · 280 л.с.","D280",2019..2023)
        europe("Volvo","FMX","FMX · D11 или D13","FMX",2020..2026)
        row("IVECO","Stralis",2014..2019,"STRALIS_ECB2","J1939 · Cursor · ECB2",
            "Только Stralis AS/AT/AD Euro VI, Cursor 9/11/13, EDC17CV41, ECB2 250 кбит/с на 6/14. Проверьте прохождение DM1/DM2. Исключить WWH-OBD, VDB 1/9 и BC2."+direct,slow)


        // Mack MD section 3, VECU5 US2021 topology and 9-pin table.
        row("Mack","MD",2021..2025,"MD_VECU5_DL10","MD · Cummins B6.7 · DL10",
            "Только дизель MD с VECU5 и схемой US2021. Подтвердите DL10 Cummins OBD 500 кбит/с на C/D Type II. Не использовать F/G (DL1, 250 кбит/с), J1962, DL5 или MD Electric."+round,fast)
        row("SITRAK","C7H Nano+TFT",2022..2022,"C7H_NANO_VCU22","Nano + TFT · VCU A104 · P-CAN",
            "Только C7H по схеме Nano+TFT 2022 с VCU A104. XOBD 11H KC и 12L KD, прямой кабель. Подтвердите P-CAN J1939-73 250 кбит/с с DM1/DM2. Исключить D-CAN 6/14 UDS, пару 3/11, MAX, вариант без VCU и другие редакции.",power)

        // Engine choices are bounded by the type approval, not manufacturer aliases.
        // Never translate an ISF or a controller part number directly to a CAN route.
        fun cummins(make:String,models:String,years:IntRange,id:String,engine:String,only:String) {
            row(make,models,years,"ISF_"+id,"Cummins "+engine,
                "Только "+only+". Сверьте исполнение двигателя "+engine+" и блок по табличке. "+
                "Обязательна отдельная схема шасси с сервисом J1939-73 на колодке и одной скоростью. "+
                "Номер ЭБУ не определяет линию. Не для ISO, K-линии, телематики или иной разводки."+direct,onBoard)
        }
        cummins("ГАЗ","2705|3302",2011..2012,"BUSINESS_28","ISF2.8s3129T · CM2220",
            "грузовая ГАЗель Бизнес Евро-3, без пассажирских версий, не Микас")
        cummins("ГАЗ","33106|Валдай",2013..2015,"33106_38","ISF3.8 · CM2220A",
            "ГАЗ-33106 Евро-4 с X53, сверить 5293524, не 33104, NEXT или Валдай 8")
        cummins("ГАЗ","Валдай NEXT",2021..2022,"NEXT_28","ISF2.8 · CM2220C",
            "Валдай NEXT Евро-5 2,8 л, сверить 5293526, не 33106 и не G21B")
        cummins("МАЗ","4371W1",2013..2017,"4371W1","ISF3.8 · CM2220",
            "4371W1 с мотором 168 л.с. Евро-4 и XS636 по 4371W1-3800060-000 Э3. Исключить 4371W2, 4ISBe и круглую колодку")
        // 4371W1–3902002 РЭ, fig. 3.4.1 lists the pins for the two engines.
        // No transfer of the W1 loom designation or assumption about bitrate.
        row("МАЗ","4371W2",2013..2015,"MAZ_W2_4ISBE","4ISBe4185 · Евро-4",
            "Только 4371W2 с Cummins 4ISBe4185 Евро-4. РЭ 4371W1–3902002, рис. 3.4.1, поз. 9. "+
            "Сверить питание 24 В на 16, массу на 4 и допустимость кабеля. Исключить W1, ISF3.8, K7 и L15. "+
            "Нужны подтверждение J1939-73 и одна известная скорость. При сомнении используйте код по лампе."+direct,onBoard)

        // UK N-series. R49 Annex 9B Appendix 6 also permits ISO 27145.
        // Only a matching service diagram can establish the actual diagnostic socket.
        fun uk(model:String,year:Int,engine:String) {
            row("Isuzu",model,year..year,"ISUZU_UK_"+model.replace(".",""),engine+" · UK",
                "Только британское грузовое шасси "+model+" · "+engine+" · Euro VI. Сверьте омологацию по Правилам ООН № 49, "+
                "приложение 9B, и отдельное подтверждение диагностики J1939-73 с известной скоростью на прямом разъёме. "+
                "При ISO 27145, DoIP, отдельном Yazaki или 9 контактах отмените. Не для ABS TK4-24."+direct,onBoard)
        }
        uk("N75.150",2023,"4JZ1 · 150 PS · МКПП · 7,5 т")
        uk("N75.190",2024,"4HK1E6-E · 190 PS · Box (E) · 7,5 т")
        uk("N75.175",2026,"4JZ1 · 175 PS · ISIM · 7,5 т")
        uk("N55.150N",2026,"4JZ1 · 150 PS · ISIM · 5,5 т")
        cummins("JAC","N75|N80|N90|N120|N721",2021..2024,"JAC_38","ISF3.8S5154 или S5168 · семейство CM2220",
            "шасси по ОТТС ТС RU Е-KZ.АБ58.00467.Р5, выпуск 05.11.2021–17.05.2024, Евро-5. Проверить мотор для конкретной модификации, исключить N90X, N120X и 4,5 л")
        cummins("КамАЗ","Компас 9",2023..2024,"COMPASS9","ISF3.8S5154 · семейство CM2220",
            "Компас 9, 4×2, 9500 кг, Евро-5 по РЭ 03.2023. Исключить КАМАЗ 590 и проводку JAC")
        cummins("КамАЗ","Компас 12",2023..2024,"COMPASS12","ISF3.8S5168 · семейство CM2220",
            "Компас 12, 4×2, 11990 кг, Евро-5 по РЭ 03.2023. Не использовать схему Компас 9 или JAC")
        cummins("Foton","Aumark S100|S100",2024..2024,"AUMARK100","ISF3.8s5154 · CM2220C",
            "грузовик Aumark S100 Евро-5, 154 л.с., сверить BJX. Не распространять на BJ1099 или EST M")
        cummins("Foton","Aumark S120|S120",2024..2024,"AUMARK120","ISF3.8s5168 · семейство CM2220",
            "грузовик Aumark S120 BJ1128 Евро-5, 168 л.с. Не переносить колодку C10 с BJ1099")

        // Ural, supplement for Euro 5 table 3.12. Confirm the full truck index.
        for ((suffix,engine) in listOf("72" to "53623-10","74" to "53613-10","76" to "53603")) {
            row("Урал","44202 Next",2018..2026,"URAL_NEXT_"+suffix,"44202 · "+suffix+" · ЯМЗ-"+engine,
                "Только седельный тягач NEXT 44202-5311-"+suffix+" или 44202-5511-"+suffix+" с ЯМЗ-"+engine+
                " по заводской таблице. Проверить блок и поддержку DM1/DM2. Исключить блоки с диагностикой только по K-линии."+direct,onBoard)
        }
        row("Урал","5557 Next",2021..2025,"URAL_NEXT_5557","5557-72 · ЯМЗ-53623-10",
            "Только гражданское грузовое шасси NEXT 5557-72 Евро-5 с подтверждённым ЯМЗ-53623-10. Проверить ЭБУ и наличие DM1/DM2. Не для 55571, 5557-80, вахтовых или других пассажирских машин."+direct,onBoard)

        fun canter(names:String,kw:Int) {
            row("Mitsubishi Fuso",names,2022..2025,"CANTER_4P10_"+kw,"Canter · 4P10 · "+kw+" кВт",
                "Только европейский Canter 3,5 т, дизель 4P10 "+kw+" кВт Euro VI по Правилам ООН 49. "+
                "Проверьте документированный доступ к J1939-73, DM1/DM2 и скорость. Исключить ISO 27145, обычный EOBD без J1939, eCanter и другие рынки."+direct,onBoard)
        }
        canter("Canter 3C13|Canter 3S13",96)
        canter("Canter 3C15|Canter 3S15",110)

        // E-CN.АБ58.01184.Р3. Production date and diagnostic socket must be
        // checked independently. The suffix decides which engine to check.
        fun dfa(models:String,variant:String,engine:String,tag:String) {
            for(model in models.split('|')) {
                val exact=if(model.last().isDigit())variant else model
                cummins("Dongfeng",model,2023..2026,"DFA_"+tag,"ISF3.8"+engine,
                    "DFA Евро-5, "+exact+" по ОТТС Е-CN.АБ58.01184.Р3 с 03.08.2023 по 15.02.2026. "+
                    "Сверить точную дату выпуска, номер ECM и заводское подтверждение J1939-73. Не для ZD30, B4.5 или только WWH-OBD")
            }
        }
        dfa("C80|C80N|C80S","C80S, C80N или C80L","s5154","80")
        dfa("C100|C100T","C100T, C100S или C100M","s5154","100T")
        dfa("C100|C100N","C100N или C100L","S5168","100N")
        dfa("C120|C120S|C120T","C120T или C120S","s5154","120T")
        dfa("C120|C120N|C120L","C120M, C120N или C120L","S5168","120N")

        // Short menu labels. Require an exact full designation on the chassis
        // plate. No fallback from a Latin letter to a Cyrillic service key.
        for(base in listOf("5340","6312")){
            row("МАЗ",base,2013..2026,"MAZ_SHORT_"+base,"МАЗ-"+base+"В9 · ЯМЗ-651 · EDC7",
                "Только "+base+"В9 Евро-4 с ЯМЗ-651 и Bosch EDC7. Полный индекс обязателен. "+
                "Исключить В7, С5, С9, K-линию и ISO. На разъёме ЭСУ двигателя подтвердите J1939-73 и скорость."+direct,onBoard)
        }
        // GB 17691-2018 permits several different services. Market, exact
        // chassis and engine are filters, not proof of the selected service.
        china("Dongfeng","Tianjin|DFH","DFH1180EX7","Tianjin KR · DFH1180EX7 · 4×2 · B6.2NS6B245")
        china("Dongfeng","Tianlong","DFH4250D4","Tianlong KL · DFH4250D4 · 6×4 · DDi11E465-60")
        china("HOWO","MAX","HOWO_MAX","MAX · ZZ4257V344KF1 · 6×4 · WP13.480E62")
        china("HOWO","TX","HOWO_TX","TX · ZZ4257V324GF1 · 6×4 · WP10H400E62")
        china("HOWO","Tongshuai","TONGSHUAI","Tongshuai · ZZ5047CCYG3315F142 · WP25Q160E62")
        china("SITRAK","G series","G7S","G7S · ZZ4256W324HF1B · 6×4 · MC13H.54-61")
        china("FAW","CA4180","CA4180_J6E","J6E · CA4180P66K24E6 · 4×2 · CA6DM3-56E6")
        china("FAW","CA4250","CA4250_J6P","J6P · CA4250P66K24T1E6 · 6×4 · CA6DM2-46E66")
        china("Shacman","L5000","L5000","L5000 · SX1189LA501F2 · 4×2 · WP4.6NQ220E61A")
        china("Shacman","H6000|SX 425","H6000","H6000 · SX4259RD4Q1 · 6×4 · WP13H600E68")
        china("Shacman","SX 331","SX331_X3000","X3000 · SX33195D406 · 8×4 · WP13.550E62")
        china("Foton","Aumark S1","S1_156","S1 · BJ1088VEJEA-F3 · F2.8NS6B156")

        // Australian Kenworth. CAT 8314 COE 10/11 (34–35), Con 05/09 (33–34)
        // and CCR2A3 07/15 (25–30, 42–45). The drawing identifies the truck
        // connector, not its speed. Require the original J1939-13 Type I as well.
        fun aus(models:String,years:IntRange,tag:String,family:String,variant:String) {
            row("Kenworth",models,years,"TYPE1_AU_"+tag,"Австралия · "+family+" · Deutsch 9 Type I",
                "Только Австралия. "+variant+" Штатная чёрная колодка диагностики грузовика Deutsch 9 Type I, "+
                "J1939-73 на C/D, 250 кбит/с. Не для зелёной Type II, DAVIE, кабеля двигателя или иной схемы."+round,slow)
        }
        aus("K108",2009..2011,"K108","K108","Выпуск 07.2009–03.2011, схема P94-1710.")
        aus("K200",2011..2011,"K200","K200","Выпуск с 04.2011, только схема P94-1710.")
        aus("T408|T608|T658|T908",2008..2009,"CON08","Серия 08","Только серия 08 по P94-1710 ревизии A.")
        aus("T359",2014..2015,"CCR_ISL","ISLe5 · CM2150E",
            "С 02.2014, Gen 2 CCR, Cummins ISLe5 CM2150E. Сверьте P94-2168, разъём P20-1199.")
        aus("T403|T409|T609|T659|T909|C509",2014..2015,"CCR_ISX","ISXe5 · CM2250",
            "С 02.2014, Gen 2 CCR, Cummins ISXe5 CM2250. Сверьте P94-2166, разъём P20-1199. Исключить MX-13 и другие версии ISX.")

        // Named North American configurations. The Deutsch shell alone is insufficient.
        fun black(make:String,models:String,years:IntRange,tag:String,equipment:String){
            row(make,models,years,"TYPE1_"+tag,"J1939 · "+equipment,
                "США и Канада. Только "+equipment+" с подтверждённым J1939-73 250 кбит/с на основной чёрной Type I C/D. Не для зелёной Type II, 6 контактов и переходников J1708."+round,slow)
        }
        black("International","7400|7600",2005..2007,"INTL1650","S08315 · 1650 · выпуск 01.10.2005–28.02.2007")
        black("Kenworth","W900B|W900L",2001..2012,"W900","W900 · штатная резьбовая колодка Deutsch 9")
        black("Sterling","AT9500",2006..2006,"STERLING_160012","AT9500 · только опция 160-012 · исключить 160-010 с J1587/J1708")
        black("Kenworth","T300",2001..2007,"T300","T300 · основной порт")
        black("Kenworth","T600",2001..2007,"T600","T600 · основной порт")
        black("Mack","CH|CH613",2000..2003,"CH613","CH613 · E-Tech · V-MAC III")
    }
    private val byKey=entries.groupBy { it.make to it.model }
    val makes=entries.map { it.make }.toSet()
    fun models(make:String)=entries.filter { it.make==make }.map { it.model }.toSet()
    fun find(v:MiniSelectedRead):List<Entry> {
        if(v.system!=null)return emptyList()
        return byKey[v.make to v.model].orEmpty().filter { v.year in it.years }
    }

    /** Read-only view of the current attempt. A source may be present because
     * only an identity or a fragment was received. Never infer an empty list. */
    fun answers(route:CdpJ1939Route, rows:List<MiniScanBlock>):String {
        val prefix=route.name+"/"
        val bySource=rows.mapNotNull { row ->
            if(!row.responded || !row.id.startsWith(prefix))return@mapNotNull null
            val address=row.id.removePrefix(prefix).toIntOrNull() ?: return@mapNotNull null
            if(address !in 0..253 || row.id!=prefix+address)return@mapNotNull null
            address to row
        }.groupBy({it.first},{it.second}).toSortedMap()
        if(bySource.isEmpty())return "На выбранной сети нет подтверждённых ответов. Наличие ошибок неизвестно."
        val lines=bySource.map { (source,items) ->
            val sa=source.toString(16).uppercase().padStart(2,'0')
            val row=items.singleOrNull()
            val status=when {
                row==null -> "несколько записей, сверьте журнал"
                row.refused -> "отказ в чтении"
                row.linkOnly -> "только идентификация"
                row.activeResult==null && row.storedResult==null -> "списки не подтверждены"
                else -> (if(row.complete)"" else "неполный ответ · ")+
                    "DM1 — "+(row.activeResult ?: "нет данных")+" · DM2 — "+(row.storedResult ?: "нет данных")
            }
            "SA "+sa+" · "+miniSourceTitle(source)+"\n"+status
        }
        return "Ответивших адресов · "+bySource.size+" · J1939 "+route.label+"\n"+
            lines.joinToString("\n")+"\nНазначение блока предположено по адресу. Отсутствие ответа не исключает ошибок."
    }
}
