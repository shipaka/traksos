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
    private const val man = "https://www.man.eu/ntg_media/media/content_medien/doc/bw_france/pressemeldungen_2/CP_40_ans_de_MAN_TB_France_-_Longue_distance.pdf#page=5"

    private data class ApplicationSource(val title:String,val detail:String,val url:String)

    private data class Edition(
        val make:String, val base:String, val years:IntRange, val connector:String,
        val check:String, val document:String, val circuit:String,
        val wiringUrl:String, val speedUrl:String = wiringUrl,
        val profile:MiniObdVehicle=MiniObdVehicle.EU_HD_250,
        val emission:String="Евро-4/5", val displayConnector:String=connector,
        val applications:List<ApplicationSource> = emptyList()
    ) {
        val label = "$base · $emission · $connector"
        val display = "$base · $emission · $displayConnector"
        val autoRate get() = profile==MiniObdVehicle.EU_HD_AUTO
        val equipment = "Только дизель для ЕС, $emission. $check " +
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

        // Phoenix has its own A100 diagram. The shared name with DAF is not
        // used for matching. Keep Euro VI PCI/EAS-3 and the FMS port separate.
        add(Edition("Tatra","Phoenix",2012..2014,"PACCAR MX · A100",
            "Только гражданский Phoenix с PACCAR MX 12,9 л, DMCI, VIC-3 и штатной колодкой HD-OBD A100 на 16 контактов. Исключить Евро-6 и разъём FMS.",
            "Tatra Phoenix · руководство для кузовостроителей, §§11, 13.23",
            "На A100 диагностическая D-CAN. Контакт 6 H, провод 3783 к D358 B12. Контакт 14 L, провод 3782 к D358 B06. " +
                "Архитектура CAN 2.0B на 250 кбит/с. Контакт 3 относится к K-линии EBS и не используется.",
            "https://manualzz.com/doc/4525107/tatra-phoenix-lkw-handbuch",
            emission="Евро-5",applications=listOf(ApplicationSource(
                "Tatra Phoenix · двигатели, март 2012, с. 4",
                "PACCAR MX265, MX300, MX340 и MX375. Для этого опроса выбрано только исполнение Евро-5 с DMCI.",
                "https://www.tatratrucks.com/underwood/download/files/tatra-phoenix-product-data_en.pdf#page=4"))))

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
        // Keep the original label as the storage key. New engine applications
        // use the same physical connector, channel detection and OBD services.
        fun x200(model:String,years:IntRange,key:String,engine:String=key,proof:ApplicationSource?=null) {
            add(Edition("MAN",model,years,"$key · HD-OBD X200",
                "Двигатель $engine. Нужен штатный HD-OBD X200 на 16 контактов. Старый X200 на 12 контактов не подходит.",
                "MAN T62 · HD-OBD X200, с. 137–141",
                "Только HD-OBD X200 на 16 контактов. Контакт 6 H, 14 L. " +
                    "Скорость этой пары заранее не задана. Контакт 3 с K-линией и внутренние шины не используются.",
                "https://www.scribd.com/document/584059768/MAN-Instrumentation",
                "https://cdn.standards.iteh.ai/samples/67245/caab5ce7ee9b41f8a2f59d60c812c0f7/ISO-15765-4-2016.pdf#page=11",
                MiniObdVehicle.EU_HD_AUTO,displayConnector="$engine · HD-OBD X200",
                applications=if(proof==null)emptyList() else listOf(
                    ApplicationSource("MAN · тяжёлые грузовики, с. 5–6",
                        "Исполнение $model с двигателем $engine. Поколение и экологический класс сверяют отдельно.",man),
                    proof)))
        }
        x200("TGA",2006..2007,"D20","D20 или D2676 (с мая 2006 г.)",
            ApplicationSource("MANN-FILTER · TGA, с. 326",
                "D2676 Евро-4/5, 353 кВт, 18.480, 18.483 и 18.484 с мая 2006 по декабрь 2007 г.",
                "https://www.mann-filter.com/content/dam/website/mann-filter/mann-filter-com/de/dokumente/MANN-FILTER_LKW_Katalog_2020_21.pdf#page=326"))
        for(model in listOf("TGL","TGM"))x200(model,2007..2013,"D08")
        x200("TGS",2008..2013,"D20 или D26")
        x200("TGX",2008..2013,"D20 или D26","D20, D26 или D2868 V8 Евро-5",
            ApplicationSource("MANN-FILTER · TGX, D2868",
                "V8 D2868, 500 кВт, Евро-5 с октября 2007 по июнь 2014 г. В Mini оставлено окно 2008–2013.",
                "https://www.mann-filter.com/en/catalog/search-results/product.html/hu13125/3x_mann-filter.html"))
    }

    fun displayLabel(v:MiniSelectedRead):String? = if(v.make!="MAN" || v.system!=null)null else
        editions.singleOrNull { it.make==v.make && it.label==v.model && v.year in it.years }?.display

    val europeanApplications = editions.flatMap { e ->
        e.years.map { year -> MiniObdApplications.Application(
            e.make,e.label,year,e.profile,e.equipment) }
    }

    // One registration point for these independent standard OBD tables.
    val applications = europeanApplications + MiniExtraApplications.applications

    // Display-only references. No reverse mapping from a URL, label fragment or ECU.
    val sources by lazy {
        editions.flatMap { e ->
            fun ref(title:String,text:String,url:String) = MiniDiagnosticSources.Ref(
                e.make,listOf(e.label),e.years,MiniDiagnosticSources.Kind.WIRING,title,text,url)
            buildList {
                add(ref(e.document,e.circuit,e.wiringUrl))
                for(proof in e.applications) add(MiniDiagnosticSources.Ref(
                    e.make,listOf(e.label),e.years,MiniDiagnosticSources.Kind.UNITS,proof.title,proof.detail,proof.url))
                if(e.autoRate) add(ref("ISO 15765-4 · поиск скорости",
                    "Адаптер определяет 250 или 500 кбит/с на диагностической паре. " +
                        "Без подтверждённого канала и ответа на 01 00 списки не запрашиваются.",e.speedUrl))
                else if(e.speedUrl!=e.wiringUrl) add(ref("Скорость сети · "+e.base,
                    "Проверяем только 250 кбит/с. При другой скорости списки ошибок не запрашиваются.",e.speedUrl))
                add(ref("Директива 2005/78/EC · приложение IV, §6.8",
                    "Допускаются ISO 15765-4 и SAE J1939. Этот вариант проверяет только ISO. " +
                        "Нужен ответ ЭБУ на 01 00. Затем 03 и 07 читают сохранённые и ожидающие коды.",directive))
            }
        } + MiniExtraApplications.sources
    }
}
