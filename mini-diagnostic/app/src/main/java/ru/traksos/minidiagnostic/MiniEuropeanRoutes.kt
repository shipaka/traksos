package ru.traksos.minidiagnostic

/**
 * Exact European heavy-duty EOBD installations. Year limits narrow the search and
 * do not certify every chassis in a series. Retain the distinct original keys
 * for the master's wiring-diagram routes and their separate permissions.
 *
 * Directive 2005/78/EC, Annex IV §6.8.2–4 permits ISO 15765-4 / ISO 15031-5
 * OR SAE J1939. These entries offer only the standard OBD detection branch.
 * MiniObdCan must see ISO 15765-4 at an allowed rate and a valid PID 00 reply
 * before 03/07. For HD-OBD X200 the reported rate is discovered, not preset.
 * No assumed ECU address, J1939 retry, K-line selection or second bus.
 */
internal object MiniEuropeanRoutes {
    private const val directive = "https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX%3A32005L0078"
    private const val daf = "https://www.dafbbi.com/-/media/files/bbi/euro-3-5/bodybuilder-guidelines/en/bbg201222en.pdf?rev=348d30f2908749c09994bc95f8e00ff1"
    private const val mercedes = "https://www.scribd.com/document/591987902/1511-8410-02-01-F-102-TR"

    private data class Edition(
        val make:String, val base:String, val years:IntRange, val connector:String,
        val check:String, val document:String, val circuit:String,
        val wiringUrl:String, val speedUrl:String = wiringUrl,
        val profile:MiniObdVehicle=MiniObdVehicle.EU_HD_250
    ) {
        val label = "$base · Евро-4/5 · $connector"
        val autoRate get() = profile==MiniObdVehicle.EU_HD_AUTO
        val equipment = "Только дизель для ЕС, Евро-4/5. $check " +
            (if(autoRate)"Адаптер проверит ISO 15765-4 и определит скорость (250 или 500 кбит/с)."
             else "Проверим связь с двигателем по ISO 15765-4 на 250 кбит/с.") +
            " При другом протоколе опрос остановится."
    }

    private val editions = buildList {
        // BBI 201222 §12.34 and p.234. The 250 rate is a filter based on the
        // network architecture, not proof of an ISO response on every A100.
        fun a100(model:String,vic:String,page:Int) {
            add(Edition("DAF",model,2008..2012,"A100",
                "Нужна штатная колодка HD-OBD A100 на 16 контактов. Разъём FMS не подходит.",
                "DAF BBI 2012 · §12.34, с. $page",
                "A100 D-CAN. Контакт 6 H, провод 3783 к $vic B12. Контакт 14 L, провод 3782 к $vic B06. " +
                    "250 кбит/с указаны для архитектуры CAN. Скорость на колодке проверяет адаптер. K-линия EBS не используется.",
                "$daf#page=$page","$daf#page=234"))
        }
        for(model in listOf("LF45","LF55","CF65"))a100(model,"D358L",403)
        for(model in listOf("CF75","CF85","XF105"))a100(model,"D358",404)

        fun ecb(model:String,engine:String,document:String,detail:String,wiring:String,speed:String = wiring) {
            add(Edition("IVECO",model,2007..2013,"$engine · ECB",
                "Только $engine с отдельной колодкой EOBD двигателя на 16 контактов. Колодка на 30 контактов не подходит.",
                document,"ECB, 250 кбит/с. Контакт 6 H, 14 L. $detail Внутренняя сеть VDB исключена.",
                wiring,speed))
        }
        ecb("Eurocargo","Tector","IVECO Euro 4 · Easy MUX EuroCargo",
            "Диагностический разъём OBD системы SCR. Для Euro VI с ECB2 нужна другая схема.",
            "https://www.scribd.com/presentation/533025474/EURO4-Easy-MUX-EuroCargo")
        ecb("Stralis","Cursor BC2","IVECO Stralis BC2 · 603.93.746, рис. 9",
            "Синяя колодка OBD. Сеть EDC7, VCM и DCU15. Диагностика через OBD не обещает прямого доступа ко всем блокам.",
            "https://www.scribd.com/document/364454018/Iveco-Stralis-Bc2-Circuit-Diagrams",
            "https://pdfcoffee.com/stralis-21-pdf-free.html")
        ecb("Trakker","Cursor","IVECO Trakker · E24, с. 124",
            "Синяя колодка 72069 слева от бортового компьютера. Не для EuroTrakker.",
            "https://www.scribd.com/document/831666831/E24-Trakker-Export-GB",
            "https://www.scribd.com/document/362453512/242656741-euro-trakker-repair-manual-electrical-pdf")

        fun x13(model:String,years:IntRange,location:String) {
            add(Edition("Mercedes-Benz",model,years,"X13",
                "Колодка X13 на 16 контактов $location. Круглый разъём не подходит.",
                "Mercedes-Benz NEBN-ME263 · §5.1–5.3, с. 24, 26, 28",
                "X13 EOBD к Z3. Контакт 6 H, 14 L, диагностическая CAN 250 кбит/с. " +
                    "Линии 7 и 9 не используются. Фирменный опрос Actros MP3 сюда не переносится.",
                mercedes))
        }
        for(model in listOf("Atego 2","Axor 2"))x13(model,2007..2012,"у рулевой колонки")
        x13("Actros MP2",2007..2008,"над ногами пассажира")

        // MAN used X200 for two incompatible connectors. Only the newer regulated
        // HD-OBD socket qualifies. Do not copy the M-CAN or T-CAN bitrate.
        // Generation / engines, pp.4–6:
        // https://www.man.eu/ntg_media/media/content_medien/doc/bw_france/pressemeldungen_2/CP_40_ans_de_MAN_TB_France_-_Longue_distance.pdf#page=5
        fun x200(model:String,years:IntRange,engine:String) {
            add(Edition("MAN",model,years,"$engine · HD-OBD X200",
                "Нужен двигатель $engine и штатный HD-OBD X200 на 16 контактов. Старый X200 на 12 контактов не подходит.",
                "MAN T62 · HD-OBD X200, с. 137–141",
                "Только HD-OBD X200 на 16 контактов. Контакт 6 H, 14 L. " +
                    "Скорость этой пары заранее не задана. Контакт 3 с K-линией и внутренние шины не используются.",
                "https://www.scribd.com/document/584059768/MAN-Instrumentation",
                "https://cdn.standards.iteh.ai/samples/67245/caab5ce7ee9b41f8a2f59d60c812c0f7/ISO-15765-4-2016.pdf#page=11",
                MiniObdVehicle.EU_HD_AUTO))
        }
        x200("TGA",2006..2007,"D20")
        for(model in listOf("TGL","TGM"))x200(model,2007..2013,"D08")
        for(model in listOf("TGS","TGX"))x200(model,2008..2013,"D20 или D26")
    }

    val applications = editions.flatMap { e ->
        e.years.map { year -> MiniObdApplications.Application(
            e.make,e.label,year,e.profile,e.equipment) }
    }

    // Display-only references. No reverse mapping from a URL, label fragment or ECU.
    val sources by lazy {
        editions.flatMap { e ->
            fun ref(title:String,text:String,url:String) = MiniDiagnosticSources.Ref(
                e.make,listOf(e.label),e.years,MiniDiagnosticSources.Kind.WIRING,title,text,url)
            buildList {
                add(ref(e.document,e.circuit,e.wiringUrl))
                if(e.autoRate) add(ref("ISO 15765-4 · поиск скорости",
                    "Адаптер определяет 250 или 500 кбит/с на диагностической паре. " +
                        "Без подтверждённого канала и ответа на 01 00 списки не запрашиваются.",e.speedUrl))
                else if(e.speedUrl!=e.wiringUrl) add(ref("Скорость сети · "+e.base,
                    "Проверяем только 250 кбит/с. При другой скорости списки ошибок не запрашиваются.",e.speedUrl))
                add(ref("Директива 2005/78/EC · приложение IV, §6.8",
                    "Допускаются ISO 15765-4 и SAE J1939. Этот вариант проверяет только ISO. " +
                        "Нужен ответ ЭБУ на 01 00. Затем 03 и 07 читают сохранённые и ожидающие коды.",directive))
            }
        }
    }
}
