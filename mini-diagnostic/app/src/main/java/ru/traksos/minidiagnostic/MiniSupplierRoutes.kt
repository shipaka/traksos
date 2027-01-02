package ru.traksos.minidiagnostic

/**
 * #447. Resolve complete labels only. Equipment, wiring and emissions services
 * are independent evidence. These entries reuse the existing readers unchanged.
 * The sources index is a projection for people, never a transport input.
 */
internal object MiniSupplierRoutes {
    private const val KAMAZ = "КамАЗ"
    private const val GAZ = "ГАЗ"
    private const val RENAULT = "Renault Trucks"
    private const val LANDER = "Premium · Lander DXi · Евро-4"
    private const val DISTRIBUTION = "Premium · Distribution DXi · Евро-4"
    private val premiumYears = 2007..2008
    private const val PREMIUM_CHECK = "Только Premium Lander или Distribution DXi Евро-4. " +
        "Сверьте штатную колодку EOBD по BB06021 и сеть J1939-ENG на проводах 0462/0463. " +
        "Исключить Premium Route, Евро-3, Евро-5 и FMS."
    private const val K65111 = "65111 · 740.62-280 · Bosch MS6.1"
    private const val NEXT = "ГАЗон NEXT · ЯМЗ-53443 / 53445 · Bosch EDC17"
    private const val EDC17 = MiniYamzApplications.EDC17
    private const val EDC7 = MiniYamzApplications.EDC7
    private const val MS61 = "Bosch MS6.1"
    private const val SCANMATIK = "https://www.scanmatik.ru/downloads/Scanmatik2.pdf"
    private const val YAMZ = MiniYamzApplications.MANUAL
    private const val YAMZ_GAZ = "https://ds-yar.ru/store/docs/ymz/ЯМЗ%2053443.3902150-20%20РЭ.pdf"
    private const val VEGA = "https://sftp.fmsvega.com/CanDatabase/Trucks/"
    private const val DIRECT = " Сверьте по схеме моторную диагностику J1939 на OBD-16, CAN H6/L14 и прямой кабель CDP+. " +
        "Проверьте питание и массу. При другой проводке, неизвестной скорости или только K-линии отмените опрос."
    private val low = CdpJ1939Route.CAN_6_14_250

    // The wiring cards give pin numbers and speed. They do not prove a reply.
    // J1939 support comes separately from Автодизель §1.3 and АВТОАС fig. 4.
    private data class Direct(val make:String, val label:String, val years:IntRange,
        val scope:String, val check:String, val wiring:String)
    private val vegaRoutes = listOf(
        Direct(KAMAZ,K65111,2008..2011,"KAMAZ_65111_MS61",
            "Только самосвал 65111 с 740.62-280 Евро-3 и $MS61 с J1939. Исключить KWP, Cummins, круглые разъёмы и CAN2.",
            VEGA+"KAMAZ/KAMAZ_6511_2007-/KAMAZ_6511_2007-_CAN-manual_v1.0.pdf"),
        Direct(GAZ,NEXT,2021..2022,"GAZ_NEXT_EDC17",
            "Только грузовой ГАЗон NEXT 4×2, 12 В, ЯМЗ-53443-20 или 53445-20 и $EDC17. Исключить М240, МД22, ГАЗель и Садко.",
            VEGA+"Газон/Газон_Next_2021-/ГАЗон_Next_2021-_CAN-manual_v1.0.pdf")
    )
    // Both badges share a single driver choice. Retain the two exact search
    // keys. The service socket is J1939-ENG, not the cab or bodybuilder bus.
    private val premiumRoutes = listOf(LANDER,DISTRIBUTION).map { label ->
        Direct(RENAULT,label,premiumYears,"RENAULT_PREMIUM_DXI_E4",PREMIUM_CHECK,
            "https://www.scribd.com/document/895880299/03-TEA-VECU")
    }
    private val direct = (vegaRoutes + premiumRoutes).associateBy { it.label }

    fun expand(original:TruckCandidate):TruckCandidate {
        val added = direct.values.filter {
            it.make==original.maker && it.label.substringBefore(" · ") in original.families &&
                it.label !in original.families && MiniTruckPicker.exclusionReason(it.make,it.label)==null
        }.map { it.label }
        return MiniFreightliner.expand(if(added.isEmpty()) original else original.copy(families=original.families + added))
    }
    fun hasModel(make:String,model:String) = direct[model]?.make==make || MiniFreightliner.hasModel(make,model)
    fun reserved(model:String) = model in direct || MiniFreightliner.reserved(model) ||
        model.startsWith("Premium · Lander DXi") || model.startsWith("Premium · Distribution DXi") ||
        (model.startsWith("65111 · 740.") || model.startsWith("ГАЗон NEXT · ЯМЗ-")) && " · Bosch" in model

    fun offer(v:MiniSelectedRead):MiniSelectedSae.Offer? {
        if(MiniFreightliner.reserved(v.model))return MiniFreightliner.offer(v)
        val row=direct[v.model] ?: return null
        if(v.system!=null || row.make!=v.make || v.year !in row.years)return null
        val bus=if(row.make==RENAULT)"J1939-ENG" else "CAN1"
        return MiniSelectedSae.Offer(listOf(low),row.check + DIRECT +
            " Только $bus 250 кбит/с. Пробный опрос DM1 и DM2 общей сети. Ответ двигателя не гарантирован.",row.scope)
    }

    fun networkPlan(vehicle:MiniSelectedRead,confirmed:List<CdpJ1939Route>):MiniAutoRead =
        if(offer(vehicle)?.routes==confirmed) MiniAutoRead.Network(confirmed.toSet())
        else MiniAutoRead.Blocked("NO_VERIFIED_ROUTE")

    // Only completed US pickups with California OBD II. MY 2023+ can use
    // J1979-2. 13 CCR §1968.2(g)(3.4) fixes the rate, not the CAN ID width.
    // The corresponding 11-bit examples are MiniOemEvidence g8/g2, g12/g11/g0,
    // g5/g3 and g13. Never transmit the vendor-specific X-Gauge commands.
    private data class Pickup(val make:String,val models:List<String>,val years:IntRange,
        val engine:String,val gauge:String)
    private val pickups = buildList {
        val ford=listOf("F-250","F-350")
        add(Pickup("Ford",ford,2008..2010,"Super Duty · Power Stroke 6.4","6-4l-diesel"))
        add(Pickup("Ford",ford,2011..2022,"Super Duty · Power Stroke 6.7","6-7l-diesel"))
        val heavy=listOf("2500","3500")
        add(Pickup("Dodge",heavy,2008..2009,"Ram · Cummins 6.7","2007-2009-dodge-ram-with-6-7-cummins-diesel"))
        add(Pickup("Ram",heavy,2010..2012,"Cummins 6.7","2010-2012-dodge-ram-with-6-7-cummins-diesel"))
        add(Pickup("Ram",heavy,2013..2022,"Cummins 6.7","2013-2019-dodge-ram-with-6-7-cummins-diesel"))
        for((make,series) in listOf("Chevrolet" to "Silverado","GMC" to "Sierra")){
            add(Pickup(make,heavy,2011..2016,"$series HD · Duramax 6.6 LML","lml-duramax"))
            add(Pickup(make,heavy,2017..2022,"$series HD · Duramax 6.6 L5P","l5p-duramax"))
        }
        add(Pickup("Nissan",listOf("Titan"),2016..2019,"Titan XD · Cummins 5.0 V8","2016-nissan-titan"))
    }
    private fun diesel(base:String)="$base · дизель США"
    // A qualified key keeps existing gasoline diagram checks under the bare
    // model intact, including their 2014 model-year filters.
    val obd:List<MiniObdApplications.Application> by lazy {
        buildList {
            for(p in pickups) for(model in p.models) for(year in p.years){
                val equipment="Только заводской грузовой пикап США, ${p.make} $model · ${p.engine}. " +
                    "На табличке должна быть калифорнийская OBD II, полная масса до 14 000 lb включительно. " +
                    "Только SAE J1979, CAN 11 бит, 500 кбит/с. Исключить шасси без кузова, HD OBD и бензиновые версии."
                add(MiniObdApplications.Application(p.make,diesel(model),year,MiniObdVehicle.US_DIESEL,equipment))
            }
        }
    }

    // Different engines can use the same MS6.1 reader. Keep one choice per
    // chassis/line and list the compatible 740 indices in its equipment check.
    private val kamaz = buildMap {
        fun engines(models:String,engine:String,start:Int=2008) {
            for(model in models.split(' ')) put(model,engine to (start..2012))
        }
        engines("43114 43253 4326 53205 53215 53223 53229 54115 55111","740.65-240",2007)
        engines("53228","740.65-240")
        engines("43118 4355 44108 53605 65116 65117 6540","740.62-280")
        engines("5360 63501 6460 6520-06 65201 65225","740.60-360")
        engines("5460","740.60-360 или 740.63-400")
        engines("6520 6522","740.61-320")
    }

    // 4320-3902037 РЭ and Ural plant table 1–11, not the 53622 or NEXT.
    private val ural = listOf("4320-0111-61","4320-1151-61","4320-0911-60","4320-1951-60",
        "43203-1151-61","5557-1151-60","55571-1151-60","44202-0311-60","44202-0511-60")

    // Factory index (Cyrillic С). A similar Latin spelling cannot select a route.
    private data class Maz(val index:String,val engine:String,val url:String)
    private val maz=buildList {
        fun chassis(index:String,engine:String,path:String) {
            add(Maz(index,engine,"https://maz.ru/catalog/cargo/$path/"))
        }
        chassis("6312С3-587-011","53623.10","shassi/shassi-6x4/shassi-maz-6312c3/shassi-maz-6312c3-587-011")
        chassis("5340С3-525-013","53623.10","shassi/shassi-4x2/shassi-maz-5340c3/shassi-maz-5340c3-525-013")
        chassis("6312С5-555-010","53603.10","shassi/shassi-6x4/maz-6312c5/shassi-maz-6312c5-555-010")
        val flat="bortovye-gruzoviki/bortoviki-4x2/"
        chassis("5340С5-8570-000","53603.10",flat+"maz-5340s5/bortovoy-maz-5340c5-8570-000")
        for(suffix in listOf("570-005","570-000","520-000"))
            chassis("5340С3-$suffix","53623",flat+"bortovye-maz-5340s3/bortovoy-maz-5340c3-$suffix")
        for(suffix in listOf("4580-021","4520-021"))
            chassis("5550С5-$suffix","53603","samosvaly/samosvaly-4x2/maz-5550c5/samosval-maz-5550c5-$suffix")
        chassis("4381С0-2520-025","53445",flat+"maz-4381c0/bortovoy-maz-4381c0-2520-025")
        chassis("4381С0-2540-020","53445",flat+"maz-4381c0/bortovoy-maz-4381c0-2540-020-tent-shtora-zadnie-vorota")
        chassis("4381С0-2540-025","53445","shassi/shassi-4x2/shassi-maz-4381c0/shassi-maz-4381c0-2540-025")
        // Keep the exact printed designation. The third sheet repeats -065 for
        // the second configuration. It does not establish a -0005575-060.
        val c5="https://yug.maz-rus.com/upload/iblock/31b/okecvqgaipl9au7vz9n77ovjor61b276.pdf"
        val c3="https://yug.maz-rus.com/upload/iblock/dcc/tigbp6ygrqsyzwvn8ehs2t8zp07o03zh.pdf"
        fun sheet(series:String,engine:String,url:String,page:Int,vararg suffixes:String) {
            for(suffix in suffixes)add(Maz("$series-$suffix",engine,"$url#page=$page"))
        }
        sheet("6302С5","53603",c5,1,"525-080","575-080")
        sheet("6302С5","53603",c5,2,"0005525-065","0005575-065")
        sheet("6302С5","53603",c5,3,"0005525-060")
        sheet("6302С5","53603",c5,4,"0003525-080","0003575-080")
        sheet("6312С3","53623",c3,1,"525-010","0000525-710","585-010","585-710")
        sheet("6312С3","53623",c3,2,"527-010","0000587-010")
        sheet("6312С3","53623",c3,3,"527-011")
        sheet("6312С3","53623",c3,4,"529-001")
        sheet("6312С3","53623",c3,5,"529-010","0000529-710","589-010","589-710")
    }
    private fun Maz.ecu() = if(engine=="53445") EDC17 else EDC7

    // Socket evidence for driver discovery and manual rates. Windows limit the picker, not production dates.
    // Both speeds are choices, never an ordered list of probes.
    val entries:List<MiniChassisServiceLines.Entry> by lazy {
        val routes=listOf(low,CdpJ1939Route.CAN_6_14_500)
        buildList {
            for((model,pair) in kamaz){
                val (motor,years)=pair
                add(MiniChassisServiceLines.Entry(KAMAZ,"$model · $MS61",years,"KAMAZ_740_MS61",
                    "$motor · Евро-3","Только КамАЗ-$model, $motor, $MS61 с J1939. " +
                    "Исключить KWP2000, Элара, Cummins, круглые разъёмы и CAN2. Колодка ABS не подходит."+DIRECT,routes))
            }
            addAll(MiniYamzApplications.uralEntries)
            for(m in maz){
                val tag=if(m.engine=="53445") "MAZ_53445_EDC17" else "MAZ_536_EDC7"
                add(MiniChassisServiceLines.Entry("МАЗ",m.index,2021..2026,tag,"ЯМЗ-${m.engine} · ${m.ecu()}",
                    "Только МАЗ-${m.index} Евро-5 с ЯМЗ-${m.engine} и ${m.ecu()} по таблице 13 Автодизеля. " +
                    "Сверьте номер блока. Другие ЭБУ, 9- и 14-контактные колодки исключены."+DIRECT,routes))
            }
            for(model in ural) add(MiniChassisServiceLines.Entry("Урал",model,2013..2016,"URAL_65654_M240",
                "ЯМЗ-65654 · М240 V4","Только гражданский грузовик Урал-$model Евро-4 с ЯМЗ-65654 и М240 V4. " +
                "Сверьте колодку 47 по рис. 106, выход именно CAN1 двигателя и доступ к диагностическим запросам. " +
                "М240 передаёт DM1, ответ по архиву не подтверждён. Исключить ЯМЗ-536, CAN2 и АБС."+DIRECT,routes))
        }
    }

    val sources:List<MiniDiagnosticSources.Ref> by lazy {
        val wiring=MiniDiagnosticSources.Kind.WIRING
        val units=MiniDiagnosticSources.Kind.UNITS
        buildList {
            fun source(make:String,models:List<String>,years:IntRange,kind:MiniDiagnosticSources.Kind,
                       title:String,fact:String,url:String){
                add(MiniDiagnosticSources.Ref(make,models.distinct(),years,kind,title,fact,url))
            }
            addAll(MiniFreightliner.sources)
            for(row in vegaRoutes) source(row.make,listOf(row.label,row.label.substringBefore(" · ")),
                row.years,wiring,"Вега · CAN1",
                "На OBD-16 указаны 6H/14L и 250 кбит/с. Карта телематики не проверяет ответы на диагностические запросы.",
                row.wiring)
            val premium=listOf("Premium")+premiumRoutes.map { it.label }
            source(RENAULT,premium,premiumYears,wiring,"Renault Trucks · BB06021/745AN, с. 7, 10, 13–14",
                "Евро-4, J1939-ENG 250 кбит/с. На EOBD 6H (0462), 14L (0463), масса 4/5, питание 16 (+APIG, 452). " +
                "Ошибки дозирования AdBlue передаются из ADS в блок двигателя EMS. " +
                "Линии J1587 на 12/13 и KWP на 7 не используются. Ответы DM1/DM2 требуют испытания.",
                premiumRoutes.map { it.wiring }.distinct().single())
            source(RENAULT,premium,premiumYears,units,"Renault Trucks · 70 627, 09.2008, B-3",
                "Premium DXi 7 и DXi 11. MID 128 обозначает управление двигателем в справочнике. " +
                "Для сетевого опроса J1939 этот номер адресом не служит.",
                "https://www.scribd.com/document/614553001/70627-en-Fault-Code-Identification")
            source(RENAULT,premium,premiumYears,units,"Volvo Group · поставки Renault Trucks, январь 2008",
                "В сравнении с январём 2007 отдельно указаны Lander, Distribution и Route. " +
                "Окно выбора ограничено 2007–2008 гг. Исполнение Евро-4 сверяется отдельно.",
                "https://www.volvogroup.com/content/dam/volvo-group/markets/global/classic/news/2008/080304_VolvoGroup_Leveranser_Januari_2008_e.doc.pdf#page=2")
            val gaz=listOf(NEXT,"ГАЗон NEXT","ГАЗон NEXT 8.7","ГАЗон NEXT 10")
            source(GAZ,gaz,2021..2022,units,"Автодизель · табл. 1",
                "ЯМЗ-53443-20 и 53445-20 применяются на ГАЗон NEXT 4×2, 12 В. На 53445-20 ЭБУ вынесен на шасси.",YAMZ_GAZ+"#page=3")
            source(GAZ,gaz,2021..2022,units,"Автодизель · табл. 13, §4.2.2",
                "Вариант с $EDC17, номер ЯМЗ 53443.3763010-20. Сверить табличку. Для М240 выбор другой.",YAMZ+"#page=56")
            source(GAZ,gaz,2021..2022,wiring,"ЯМЗ-530 · §1.3, рис. 3",
                "CAN SAE J1939 для диагностики, моторный разъём 6H/14L. K-линия 7 отдельно.",YAMZ+"#page=10")
            val motors=kamaz.keys.flatMap { listOf(it,"$it · $MS61") } + listOf("65111",K65111)
            source(KAMAZ,motors,2007..2012,units,"Jaltest · КамАЗ 740 Евро-3",
                "Сопоставление моделей и двигателей 740.6х. При другом моторе или блоке этот вариант не подходит.",
                "https://www.jaltest.com/en/coverage/1/106/truck/kamaz/")
            source(KAMAZ,listOf("65111",K65111),2008..2011,units,"Jaltest · КамАЗ-65111",
                "Вариант с 740.62-280 и $MS61 с 2008 года. Проверьте табличку двигателя.",
                "https://www.jaltest.com/en/coverage/1/106/888/truck/kamaz/65111/")
            source(KAMAZ,motors,2007..2012,units,"АВТОАС-КАРГО · рис. 4",
                "Для $MS61 на 740 Евро-3 есть разные режимы KWP2000 и J1939. Опрос Mini относится только к варианту J1939.",
                "https://sillan.kz/upload/iblock/27b/ay6cbfhcnwt0e4t12v906vazfzkg30h8.pdf#page=11")
            source(KAMAZ,motors,2007..2012,wiring,"Сканматик · §6.6.1",
                "OBD-16 CAN1 6H/14L, двигатель K7, ABS K9. На круглой ISO-16 контакт 8 предназначен для K-линии ABS. Deutsch 9 Cummins исключён.",
                SCANMATIK+"#page=79")
            addAll(MiniYamzApplications.sources)
            for(m in maz)source("МАЗ",listOf(m.index),2021..2026,units,"Каталог МАЗ · "+m.index,
                "Для этого индекса указан ЯМЗ-${m.engine}. ЭБУ проверяется отдельно по табл. 13 Автодизеля.",m.url)
            val indexes=maz.map { it.index }
            source("МАЗ",indexes,2021..2026,units,"Автодизель · табл. 13",
                "ЯМЗ-53603 и 53623 с SCR — $EDC7. ЯМЗ-53445 — $EDC17. Применяется только при совпадении шильдика.",
                YAMZ+"#page=56")
            source("МАЗ",indexes,2021..2026,wiring,"Автодизель · §1.3, рис. 3",
                "CAN двигателя · J1939 и ISO 15765-4. Сверить H6/L14, массу 4/5 и питание 16. Протокол определяет CDP+.",
                YAMZ+"#page=10")
            source("МАЗ",indexes,2021..2026,wiring,"Сканматик · §6.7.1",
                "На 16-контактной колодке МАЗ K-линия WABCO ABS на 3 отделена от двигателя на 7 и от CAN1 на 6/14.",
                SCANMATIK+"#page=83")
            source("МАЗ",indexes,2021..2026,units,"WABCO · 815 080 037 3, §4.2.4",
                "Для ABS/ASR D/E описано отдельное подключение ISO 9141. Опрос J1939 двигателя не подтверждает чтение ABS.",
                "https://www.wabco-customercentre.com/catalog/docs/8150800373.pdf#page=38")
            val variants=ural+ural.map { it.substringBefore('-') }
            source("Урал",variants,2013..2016,units,"Урал · таблица модификаций, строки 1–11",
                "Для гражданских грузовиков с кабиной 4320 и окончаниями 60/61 сверить ЯМЗ-65654. Для автобусов выбор исключён.",
                "https://shop.uralaz.ru/upload/iblock/5bd/5bddf8c47682eb5fb2d31eb96bb05b83.pdf#page=4")
            source("Урал",variants,2013..2016,wiring,"Урал · рис. 106",
                "Диагностический разъём 47 двигателя. Перед опросом сверить наличие CAN1 на 6/14 и скорость именно этого жгута.",
                "https://shop.uralaz.ru/upload/iblock/fdc/mrhvmgr0hoekv89p91kasiqupz3rng50.pdf")
            source("Урал",variants,2013..2016,units,"АБИТ · М240 V4, §2.4 и §4",
                "CAN1 блока C38 H и C51 L. Канал CAN2 на C28/C40 другой. При неисправности поддерживается передача данных по J1939.",
                "https://abit.spb.ru/files/m240_man.pdf#page=4")
            source("Урал",variants,2013..2016,units,"АБИТ · М240, PGN 65226",
                "DM1 FECA с активными неисправностями. Периодическое сообщение не гарантирует ответ на запрос DM2.",
                "https://abit.spb.ru/files/m240_J1939.pdf#page=14")
            source("Урал",variants,2013..2016,units,"Урал · 4320-3902037 РЭ, §5.5.6.6",
                "Вариант с ABS Knorr-Bremse описан отдельно по блинк-кодам, рис. 100. Этот канал не выбирается по маркировке двигателя.",
                "https://www.sibautocentr.ru/sites/default/files/downloads/re_s-dv_65654_1_izd_pererabotannoe_2.pdf")
            for(p in pickups){
                val models=p.models+p.models.map(::diesel)
                source(p.make,models,p.years,units,"ScanGauge · "+p.engine,
                    "Примеры 11-битной адресации из таблицы X-Gauge. Mini запрашивает стандартные коды 03 и 07 после проверки 01 00.",
                    "https://www.scangauge.com/x-gauge-commands/${p.gauge}/")
            }
            for((make,rows) in pickups.groupBy { it.make }){
                val models=rows.flatMap { it.models }.distinct()
                source(make,models+models.map(::diesel),rows.minOf { it.years.first }..rows.maxOf { it.years.last },
                    wiring,"Калифорния · 13 CCR §1968.2(g)(3.4)",
                    "Для грузового исполнения, сертифицированного по этой норме, с модельного года 2008 применяется ISO 15765-4 на 500 кбит/с. С 2023 возможен J1979-2, он исключён.",
                    "https://www.law.cornell.edu/regulations/california/13-CCR-1968.2")
            }
            source("Chevrolet",listOf("2500","3500",diesel("2500"),diesel("3500")),2022..2022,wiring,
                "GM · Silverado 2500/3500HD, X84",
                "Высокоскоростная сеть сканера на 6H/14L. Пары 3/11 и 12/13 здесь не используются.",
                "https://www.gmupfitter.com/wp-content/uploads/2021/10/22_Silverado_2500_3500_Electrical_Body_Builder_SM_en_US_2021OCT28.pdf#page=184")
        }
    }
}
