package ru.traksos.minidiagnostic

// Observed VCI stages, never assertions about the physical CAN state.
internal enum class CdpFieldStage {
    IDENTITY_FAILED, RESET_UNCONFIRMED, INIT_NOT_ATTEMPTED,
    INIT_REJECTED, INIT_NO_REPLY, INIT_UNKNOWN_REPLY,
    READ_NOT_ATTEMPTED, READ_NO_REPLY, READ_NO_DATA, READ_INVALID, ECU_DATA
}
internal data class CdpFieldOutcome(val stage: CdpFieldStage, val closeAcknowledged: Boolean,
    val transportFailure: String?, val ecuCount: Int) {
    val event: String get() = "J1939_STAGE_" + stage.name
    fun message(): String = when(stage) {
        CdpFieldStage.IDENTITY_FAILED -> "Модель или версия адаптера не подтверждена; запросы ЭБУ не отправлялись."
        CdpFieldStage.RESET_UNCONFIRMED -> "Сброс адаптера не подтверждён."
        CdpFieldStage.INIT_NOT_ATTEMPTED -> "Инициализация сети не начата."
        CdpFieldStage.INIT_REJECTED -> "Autocom ответил *! при инициализации J1939. Прошивка ожидает ответ на начальный запрос; ответ ЭБУ не подтверждён. Это не таймаут Bluetooth. Не повторяйте тот же маршрут без новых данных."
        CdpFieldStage.INIT_NO_REPLY -> "Ответ адаптера на инициализацию не получен; состояние CAN неизвестно."
        CdpFieldStage.INIT_UNKNOWN_REPLY -> "Неизвестный ответ на инициализацию; состояние CAN неизвестно."
        CdpFieldStage.READ_NOT_ATTEMPTED -> "Адаптер подтвердил инициализацию, но отдельное чтение DM1 не начато."
        CdpFieldStage.READ_NO_REPLY -> "Инициализация подтверждена; ответ на чтение DM1 не получен."
        CdpFieldStage.READ_NO_DATA -> "Инициализация подтверждена; DM1 без данных. Это не отсутствие ошибок."
        CdpFieldStage.READ_INVALID -> "Инициализация подтверждена; ответ DM1 неизвестен или отклонён."
        CdpFieldStage.ECU_DATA -> "Получены кандидаты данных DM1 от источников: $ecuCount. Это не идентификация модели ЭБУ и не полный скан."
    }
}
internal object CdpFieldDiagnostic {
    fun classify(r: CdpJ1939BenchReport, route: CdpJ1939Route): CdpFieldOutcome {
        val ref = r.reference
        fun outcome(stage: CdpFieldStage, count: Int = 0) =
            CdpFieldOutcome(stage, ref?.closeConfirmed == true, r.transportFailure, count)
        if (ref == null) return outcome(CdpFieldStage.IDENTITY_FAILED)
        if (ref.failure == "RESET_UNCONFIRMED") return outcome(CdpFieldStage.RESET_UNCONFIRMED)
        val init = ref.steps.singleOrNull { it.command == route.initCommand }
            ?: return outcome(CdpFieldStage.INIT_NOT_ATTEMPTED)
        when(init.logicalReply) {
            "!" -> return outcome(CdpFieldStage.INIT_REJECTED)
            null -> return outcome(CdpFieldStage.INIT_NO_REPLY)
            "2" -> Unit
            else -> return outcome(CdpFieldStage.INIT_UNKNOWN_REPLY)
        }
        return when(val reply = ref.results[CdpEmissionRead.DM1]) {
            is CdpJ1939Reply.Data -> outcome(CdpFieldStage.ECU_DATA, reply.ecus.size)
            CdpJ1939Reply.NoData -> outcome(CdpFieldStage.READ_NO_DATA)
            CdpJ1939Reply.Invalid, CdpJ1939Reply.AdapterError -> outcome(CdpFieldStage.READ_INVALID)
            null -> outcome(if(ref.steps.any { it.command == CdpJ1939Envelope.request(CdpEmissionRead.DM1) })
                CdpFieldStage.READ_NO_REPLY else CdpFieldStage.READ_NOT_ATTEMPTED)
        }
    }
    fun allRejected(scan: CdpJ1939ScanReport): Boolean =
        scan.complete && scan.entries.isNotEmpty() && scan.entries.all {
            val result = classify(it.report,it.route)
            result.stage == CdpFieldStage.INIT_REJECTED &&
                result.closeAcknowledged && result.transportFailure == null
        }
}
