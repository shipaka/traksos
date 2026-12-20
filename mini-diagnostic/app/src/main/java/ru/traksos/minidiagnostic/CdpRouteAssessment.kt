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
