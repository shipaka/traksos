package ru.traksos.minidiagnostic

/**
 * ЯМЗ-530 Euro V only. Автодизель, §1.3 fig. 3, table 13, §4.2 and §4.4.
 * A truck index identifies an engine candidate. The Bosch part and the actual
 * engine DLC must still match. The adapter response selects the reader.
 */
internal object MiniYamzApplications {
    const val MANUAL = "https://diagnostika-perm.ru/wp-content/uploads/2022/09/Инструкция-по-диагностике-ЯМЗ-536-31.01.2018-Е4-5.pdf"
    const val EDC17 = "Bosch EDC17CV44 (0 281 020 446)"
    const val EDC7 = "Bosch EDC7 (0 281 020 111)"
    private const val URAL = "https://shop.uralaz.ru/upload/iblock/206/8rdllnfd5nirsqqcfghn5q249yl1tmxv.pdf"
    private const val NEXT = "https://uzst.ru/tech/shassi/shassi-ural-next/shassi-ural-next-5557"
    private const val TRACTOR = "44202-5311 или 44202-5511"
    private val tractors = setOf("URAL_NEXT_72","URAL_NEXT_74","URAL_NEXT_76")

    // The 2018 supplement dates the selection window, not the end of
    // production. Do not fill apparent gaps such as 4320-5911-72.
    private data class Ural(val model:String,val engine:String,val table:String)
    private val ural = buildList {
        fun row(engine:String,table:String,vararg names:String) {
            for(name in names)add(Ural(name,engine,table))
        }
        row("53623-10","3.2","4320-5981-72","55571-5121-72","4320-5111-73","4320-5911-73")
        row("53613-10","3.2","4320-5911-74","4320-5981-74","55571-5121-74","4320-5111-75")
        row("53603","3.2","4320-5911-76","4320-5981-76","55571-5121-76")
        // 5557-6151-72 and the six 44202 Next configurations already have
        // an automatic entry. Keep that one path and its original year bounds.
        row("53623-10","3.4","4320-6951-72","4320-6981-72","4320-6151-73","43203-6151-73")
        row("53613-10","3.4","4320-6951-74","4320-6981-74","5557-6151-74","4320-6151-75","43203-6151-75")
        row("53603","3.4","4320-6951-76","4320-6981-76","5557-6151-76")
        for(base in listOf("43206-5111","43206-5551","43206-6151","43206-6551")) {
            row("53653-10","3.6","$base-71")
            row("53623-10","3.6","$base-73")
        }
        row("53653-10","3.12","4320-0911-70","44202-0311-70","44202-0511-70","55571-0121-70","4320-0111-71")
        row("53623-10","3.12","4320-0911-72","44202-0311-72","44202-0511-72","55571-0121-72","4320-0111-73")
        row("53613-10","3.12","4320-0911-74","44202-0311-74","44202-0511-74","55571-0121-74","4320-0111-75")
        row("53603","3.12","4320-0911-76","44202-0311-76","44202-0511-76","55571-0121-76")
        for(base in listOf("4320-1951","4320-1981","4320-1971","5557-1151","55571-1151")) {
            row("53653-10","3.14","$base-70")
            row("53623-10","3.14","$base-72")
            row("53613-10","3.14","$base-74")
            row("53603","3.14","$base-76")
        }
        row("53653-10","3.14","4320-1151-71","43203-1151-71")
        row("53623-10","3.14","4320-1151-73","43203-1151-73")
        row("53613-10","3.14","4320-1151-75")
        for(base in listOf("4320-3171","4320-3971","44202-3511","55571-3121")) {
            row("53623-10","3.16","$base-80")
            row("53613-10","3.16","$base-82")
            row("53603","3.16","$base-84")
        }
        for(base in listOf("4320-4971","4320-4951","5557-4151","5557-4551")) {
            row("53623-10","3.18","$base-80")
            row("53613-10","3.18","$base-82")
            row("53603","3.18","$base-84")
        }
        // The second column explicitly pairs 4151-82 with 4551-83.
        row("53623-10","3.18","4320-4151-81","4320-4551-81")
        row("53613-10","3.18","4320-4151-82","4320-4551-83")
        row("53603","3.18","4320-4151-85","4320-4551-85")
        for(base in listOf("43206-0111","43206-0551","43206-1151","43206-1551")) {
            row("53653-10","3.21","$base-71")
            row("53623-10","3.21","$base-73")
        }
        for(base in listOf("43206-3111","43206-3511","43206-4151","43206-4551")) {
            row("53653-10","3.21","$base-79")
            row("53623-10","3.21","$base-81")
        }
        row("53603-10","3.23","532362-70","542362-70")
    }

    val uralEntries by lazy {
        val rates=listOf(CdpJ1939Route.CAN_6_14_250,CdpJ1939Route.CAN_6_14_500)
        ural.map { row ->
            MiniChassisServiceLines.Entry("Урал",row.model,2018..2026,"URAL_536_EDC7",
                "ЯМЗ-${row.engine} · $EDC7",
                "Только грузовой Урал-${row.model} Евро-5 с ЯМЗ-${row.engine}, SCR и $EDC7. "+
                "Сверьте штатную моторную колодку OBD-16, J1939 на H6/L14 и прямой кабель. "+
                "Исключите другие ЭБУ, сеть ABS и пассажирские исполнения.",rates)
        }
    }

    fun driverLabel(d:MiniVerifiedNetworkChoice):String =
        if(d.scope in tractors) "44202 Next · ЯМЗ-530" else d.label.substringBeforeLast(" · ")

    /** Apply only to an original pair of manual choices. No inference from
     * label substrings, suffixes, badges or an address seen on another truck. */
    fun equipment(d:MiniVerifiedNetworkChoice):String? {
        val v=d.vehicle
        if(v.system!=null || d.route!=CdpJ1939Route.CAN_6_14_250)return null
        val check=when(d.scope) {
            "MAZ_536_EDC7","MAZ_53445_EDC17" -> d.check.substringBefore(" Сверьте по схеме моторную диагностику")
            "MAZ_DUMP_530" -> "Самосвал МАЗ-${v.model}, ${d.label.substringBeforeLast(" · ")}. Евро-5, SCR, $EDC7."
            "MAZ_TRACTOR_53603" -> "Тягач 5440С5-8520 или 5440С5-8580 с окончанием 000, 002, 030 или 031. ЯМЗ-53603.10, Евро-5, SCR, $EDC7."
            "MAZ_RIGID_53603" -> "Грузовое шасси МАЗ-${v.model} с ЯМЗ-53603, Евро-5, SCR, $EDC7."
            "URAL_536_EDC7" -> d.check.substringBefore(" Сверьте штатную моторную колодку")
            in tractors -> "Тягач $TRACTOR. Окончание 72 с ЯМЗ-53623-10, 74 с ЯМЗ-53613-10 или 76 с ЯМЗ-53603. Евро-5, SCR, $EDC7."
            "URAL_NEXT_5557" -> "Только грузовое шасси 5557-6151-72 с ЯМЗ-53623-10, Евро-5, SCR, $EDC7. Пассажирские исполнения исключены."
            "GAZ_53443" -> "Только грузовой ГАЗ-${v.model} с ЯМЗ-53443 Евро-5 и $EDC17. Исключены Д-245 и 12-контактная колодка."
            "GAZ_CITY_53443" -> "Грузовой ГАЗон NEXT City C41R33-000010 7DA с ЯМЗ-53443 Евро-5 и $EDC17."
            "YMZ530_DLC" -> when(v.make to v.model) {
                "МАЗ" to "4371", "МАЗ" to "4381С0",
                "ГАЗ" to "ГАЗон NEXT 10" -> {
                    val fit=MiniEngineNetwork.find(v) ?: return null
                    "Только ${v.make} ${v.model}, ${fit.equipment}. Евро-5, $EDC17."
                }
                else -> return null
            }
            else -> return null
        }
        return check.takeIf { d in MiniVerifiedNetworkChoice.choices(v) }
    }

    // Evidence for existing service lines and the extra exact Ural indices.
    // These links are indexed for the master and never become command inputs.
    val sources:List<MiniDiagnosticSources.Ref> by lazy {
        val units=MiniDiagnosticSources.Kind.UNITS
        val wiring=MiniDiagnosticSources.Kind.WIRING
        buildList {
            fun cite(make:String,keys:List<String>,years:IntRange,title:String,note:String,url:String) {
                add(MiniDiagnosticSources.Ref(make,keys,years,units,title,note,url))
            }
            fun bosch(make:String,keys:List<String>,years:IntRange,controller:String) {
                cite(make,keys,years,"Автодизель · табл. 13, §4.2 и §4.4",
                    "Для этого варианта Евро-5 сверить $controller. Другие ЭБУ, в том числе М240, требуют отдельной схемы.",
                    "$MANUAL#page=56")
                add(MiniDiagnosticSources.Ref(make,keys,years,wiring,"Автодизель · §1.3, рис. 3",
                    "Диагностическая CAN двигателя на 6H/14L. Проверить схему шасси, массу 4/5 и питание 16. "+
                    "J1939 и ISO 15765-4 различаются по ответу адаптера. Наличие разъёма не подтверждает доступ к ошибкам.",
                    "$MANUAL#page=10"))
            }
            for(row in ural) {
                cite("Урал",listOf(row.model),2018..2026,"АЗ Урал · ДЭ 143-1, табл. ${row.table}",
                    "Урал-${row.model} с ЯМЗ-${row.engine} Евро-5. Проверить ЭБУ по табличке и наличие SCR.",URAL)
            }
            cite("Урал",listOf("44202 Next"),2018..2026,"АЗ Урал · ДЭ 143-1, табл. 3.2",
                "У тягачей $TRACTOR сверить 72 с ЯМЗ-53623-10, 74 с ЯМЗ-53613-10 или 76 с ЯМЗ-53603.",URAL)
            bosch("Урал",ural.map{it.model}+"44202 Next",2018..2026,EDC7)
            cite("Урал",listOf("5557 Next"),2021..2025,"УЗСТ · Урал NEXT 5557",
                "Индекс 5557-6151-72Е5 соответствует ЯМЗ-53623-10. Исполнение блока проверяется отдельно.",NEXT)
            bosch("Урал",listOf("5557 Next"),2021..2025,EDC7)
            val maz=buildList {
                addAll(listOf("5440С5","5340С5","6312С5-8525-012"))
                for(n in listOf(8520,8580))for(e in listOf("000","002","030","031"))add("5440С5-$n-$e")
                for(n in listOf(520,521,580,581))add("5550С3-$n-000")
                for(n in listOf(520,580))add("5550С5-$n-021")
                for(n in listOf(520,521,522,524,525,535,580,581,582,584))add("6501С5-$n-000")
            }
            bosch("МАЗ",maz,2021..2026,EDC7)
            cite("ГАЗ",listOf("3308","3309"),2017..2019,"ОТТС МТ02.00494.Р3",
                "Проверить ЯМЗ-53443. В том же семействе есть Д-245.7Е5.",
                "https://hpt.su/documents/otts/%D1%82%D1%81-ru-e-ru.%D0%BC%D1%8202.00494.%D1%803.html")
            bosch("ГАЗ",listOf("3308","3309"),2017..2019,EDC17)
            cite("ГАЗ",listOf("ГАЗон NEXT City"),2020..2020,"Постановление 613-пп от 28.07.2020",
                "Шасси City C41R33-000010 7DA с ЯМЗ-53443.", "https://www.orenb-gov.ru/doc/85418")
            bosch("ГАЗ",listOf("ГАЗон NEXT City"),2020..2020,EDC17)
            for(fit in MiniEngineNetwork.entries) {
                val url=when(fit.make to fit.model){
                    "МАЗ" to "4371" -> "https://yug.maz-rus.com/catalog/products/maz-4371-1/"
                    "МАЗ" to "4381С0" -> "https://www.maz.ru/catalog/cargo/bortovye-gruzoviki/bortoviki-4x2/maz-4381c0/bortovoy-maz-4381c0/"
                    "ГАЗ" to "ГАЗон NEXT 10" -> "https://www.avtogaz.ru/models/gazon-next/10/specifications/"
                    "ГАЗ" to "Садко NEXT" -> "https://yarmotor.com/engines-yamz/534/53443-a42/"
                    else -> continue
                }
                cite(fit.make,listOf(fit.model),fit.years,"Комплектация · ${fit.model}",
                    "Сверить исполнение по таблице комплектации. ${fit.equipment}.",url)
                if(fit.make=="ГАЗ" && fit.model=="Садко NEXT")
                    cite(fit.make,listOf(fit.model),fit.years,"53445.3902150-А РЭ · таблица 1",
                        "ЯМЗ-53443-А42 с ИТЭЛМА МД22 на шасси, 12 В. На розетке отдельно подтвердите диагностику J1939.",
                        "https://ru.scribd.com/document/656602762/53445-3902150-A-RE-08-09-2022")
                else bosch(fit.make,listOf(fit.model),fit.years,EDC17)
            }
        }
    }
}
