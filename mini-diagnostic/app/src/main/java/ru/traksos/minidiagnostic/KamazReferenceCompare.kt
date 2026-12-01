package ru.traksos.minidiagnostic

enum class KamazCompareOutcome { MATCHING_OBSERVATIONS, DIFFERENT, INCOMPLETE }
data class KamazCompareResult(val outcome: KamazCompareOutcome, val details: List<String>)

// Compare manually declared reference scope only. No automatic ECU identity,
// no hardware I/O and no assertion that the reference tool is correct.
object KamazReferenceCompare {
    fun compare(reference: String, referenceEmpty: Boolean, capture: String,
        source: Int, kind: TruckDmKind): KamazCompareResult {
        fun incomplete(reason: String) = KamazCompareResult(KamazCompareOutcome.INCOMPLETE,listOf(reason))
        if (source !in 0..253) return incomplete("Укажите подтверждённый адрес источника SA (0–253).")
        val expected = KamazEngineReport.parse(reference)
        if (expected.rejectedLines != 0 || (referenceEmpty && reference.isNotBlank()) ||
            (!referenceEmpty && expected.codes.isEmpty()))
            return incomplete("Нужен корректный список SPN/FMI или явно подтверждённый пустой ответ штатного прибора.")
        val decoded = TruckOfflineReview.decode(TruckOfflineProtocol.CAN_CAPTURE,capture)
        if (decoded.outcome == TruckReviewOutcome.INVALID) return incomplete("Запись CAN не принята.")
        // Do not match an excerpt with incomplete transport or ambiguous address claims.
        if (decoded.dmEvents.any { it is TruckCaptureEvent.Incomplete })
            return incomplete("В записи есть незавершённый диагностический обмен.")
        if (decoded.details.any { it.startsWith("NAME: конфликт") || it.contains("Cannot Claim (SA 254)") })
            return incomplete("В записи есть конфликт адресов. Сопоставление требует отдельной проверки.")
        val reports = decoded.dmEvents.filterIsInstance<TruckCaptureEvent.Complete>()
            .map { it.report }.filter { it.sourceAddress == source && it.kind == kind }
        if (reports.isEmpty()) return incomplete("Нет полного ответа выбранного источника и типа DM.")
        if (reports.any { report -> report.codes.any { it.spn == null } })
            return incomplete("Есть коды старого формата без подтверждённого SPN.")
        val observed = reports.map { report ->
            report.codes.map { ImportedEngineDtc(requireNotNull(it.spn),it.fmi) }.toSet()
        }.distinct()
        if (observed.size != 1) return incomplete("Список ошибок менялся внутри записи; требуется один сопоставимый сеанс.")
        val actual = observed.single()
        val wanted = expected.codes.toSet()
        val onlyReference = (wanted-actual).sortedWith(compareBy({it.spn},{it.fmi}))
        val onlyCapture = (actual-wanted).sortedWith(compareBy({it.spn},{it.fmi}))
        val summary = mutableListOf("SA $source / ${kind.name}: полных наблюдений ${reports.size}.",
            "Совпадающих пар SPN/FMI: ${(actual intersect wanted).size}.")
        onlyReference.forEach { summary.add("Только штатный прибор: SPN ${it.spn} / FMI ${it.fmi}") }
        onlyCapture.forEach { summary.add("Только запись CAN: SPN ${it.spn} / FMI ${it.fmi}") }
        summary.add("Сравнение импортированных наблюдений, не проверка всей машины и не подтверждение связи Autocom.")
        return KamazCompareResult(if (onlyReference.isEmpty() && onlyCapture.isEmpty())
            KamazCompareOutcome.MATCHING_OBSERVATIONS else KamazCompareOutcome.DIFFERENT,summary)
    }
}
