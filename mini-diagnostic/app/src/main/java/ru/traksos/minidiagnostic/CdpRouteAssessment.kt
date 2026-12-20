package ru.traksos.minidiagnostic

// An observation belongs to this scan, bus and source address only. Never persist a
// transmission permission or use fault count as a measure of link quality.
internal data class CdpRouteAssessment(
    val full: Map<CdpJ1939Route,List<Int>>,
    val partial: List<CdpJ1939Route>,
    val conflictingPins: Set<String>,
    val complete: Boolean
) {
    val candidate: CdpJ1939Route? = full.keys.singleOrNull()?.takeIf {
        complete && partial.isEmpty() && conflictingPins.isEmpty()
    }

    fun summary():String = buildList {
        add(when {
            !complete -> "Поиск прерван. Автовыбор отменён."
            conflictingPins.isNotEmpty() -> "Ответы на разных скоростях одной пары. Проверьте журнал и кабель."
            partial.isNotEmpty() -> "Есть неполные ответы. Автовыбор отменён."
            full.size>1 -> "Ответили несколько линий. Сравните адреса источников по каждой линии."
            candidate!=null -> "Кандидат по DM1 для повторного чтения · "+candidate.label
            else -> "Подходящий канал по DM1 не найден. Проверьте разъём и протокол блока."
        })
        full.forEach { (route, sources) ->
            add(route.label+" · SA "+sources.joinToString())
        }
        if(full.size>1 && full.values.flatten().let{it.size!=it.distinct().size})
            add("Один адрес SA встречается на разных линиях. Записи сохранены раздельно.")
        if(full.isNotEmpty()) add("Ответ DM1 не подтверждает модель ЭБУ и доступ к другим системам.")
    }.joinToString("\n")

    companion object {
        fun from(scan:CdpJ1939ScanReport):CdpRouteAssessment {
            val full=linkedMapOf<CdpJ1939Route,List<Int>>()
            val partial=mutableListOf<CdpJ1939Route>()
            for((route,report) in scan.entries) {
                val data=report.reference?.results?.get(CdpEmissionRead.DM1) as? CdpJ1939Reply.Data ?: continue
                val stage=CdpFieldDiagnostic.classify(report,route).stage
                if(stage==CdpFieldStage.DM1_CODES || stage==CdpFieldStage.DM1_ZERO_RECORD)
                    full[route]=data.ecus.map{it.source}.sorted()
                else partial.add(route)
            }
            val conflict=(full.keys+partial).groupBy{it.pins}.filterValues{it.size>1}.keys
            return CdpRouteAssessment(full,partial,conflict,scan.complete)
        }
    }
}

// Display-only evidence, intentionally not convertible into a selected route.
// Model year and the connector shell alone cannot identify the installed network.
internal fun cdpNetworkNote(maker:String?, model:String?, year:Int?):String? = when {
    maker=="Scania" && model!=null && year!=null && year>=2016 &&
        (model=="NTG" || Regex("[PGRSL](?:[0-9]{3})?(?: .+)?").matches(model)) ->
        "Scania · уточните код электросистемы по комплектации. 9742A — поколение 6. Для защищённого поколения 7 (9742B) Scania указывает SWS с VCI4. " +
        "Год, NTG и Euro 6 не определяют этот код. Поиск DM1 проверяет только J1939."
    maker=="IVECO" && year!=null && when(model) {
        "Daily", "Daily 42S", "Daily 50C", "Daily 70C" -> year>=2019
        "Daily (2019–2021)" -> year in 2019..2021
        "Daily (2021–2024)" -> year in 2021..2024
        "Daily (2024+)" -> year>=2024
        else -> false
    } ->
        "Daily · сверьте исполнение и наличие шлюза SGW. Для серий с 2019 и с 2021 года Bosch описывает отдельный разъём ST15 для сети CAN VDB. " +
        "Это не распиновка OBD. Доступ CDP+ к этой сети не подтверждён."
    maker=="Hyundai" && model in setOf("HD65","HD78") ->
        "$model · сверьте двигатель. В каталоге АВТОАС есть D4DD (Евро-3) и D4GA (Евро-4). " +
        "Для этих машин указано питание 24 В. Проверьте допустимое напряжение адаптера и кабеля. Контакты и скорость CDP+ по каталогу определить нельзя."
    maker=="Hyundai" && model=="Porter II" ->
        "Porter II · для дизеля 2,5 л D4CB каталог АВТОАС указывает диагностику двигателя. " +
        "Сверьте маркировку ЭБУ и схему машины. Поддержка J1939 через CDP+ для этого варианта не подтверждена."
    maker in setOf("SITRAK","Sinotruk") && model=="C7H" ->
        "C7H · схема Nano+TFT 2022-01, лист 10. У XOBD 6/14 связаны с D-CAN, 11/12 с P-CAN. В других схемах назначение отличается. 3/11 на этом листе не пара. "+
        "Справочник C7H §1.2.1 отдельно указывает P-CAN 250 кбит/с (J1939) и D-CAN 500 кбит/с (UDS). Сверьте исполнение и кабель. Здесь опрашивается только J1939."
    maker in setOf("SITRAK","Sinotruk","HOWO") ->
        "Проверьте схему именно этого разъёма. На отдельных C7H контакты 3 и 11 относятся к разным сетям. Не переносите распиновку между моделями."
    maker=="Isuzu" && model in setOf("N series","Elf","NPR","NQR","NMR","NLR","NPS","NKR","NHR") ->
        "Isuzu N-Series · в руководстве VL20 IDN описаны J1939 250 кбит/с и ISO CAN 500 кбит/с. Контакты и исполнение требуют сверки. Поиск J1939 не проверяет ISO CAN."
    maker=="Volvo" && model in setOf("VN","VNL") && year==2025 ->
        "Только VN (4) североамериканского модельного года 2025 · бюллетень SNV24-002. На 6/14 указана ISO CAN 500 кбит/с для UDS. Часть контактов занята Ethernet. Ответа J1939 может не быть."
    else -> null
}
